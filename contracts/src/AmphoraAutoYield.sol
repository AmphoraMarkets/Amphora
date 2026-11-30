// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IMorpho, IERC20, MarketParams} from "./AmphoraMorphoSwap.sol";

interface IERC4626 {
    function asset() external view returns (address);
    function balanceOf(address) external view returns (uint256);
    function convertToAssets(uint256 shares) external view returns (uint256);
    function redeem(uint256 shares, address receiver, address owner) external returns (uint256 assets);
    function withdraw(uint256 assets, address receiver, address owner) external returns (uint256 shares);
    function deposit(uint256 assets, address receiver) external returns (uint256 shares);
}
interface IAavePoolRepay { function repay(address asset, uint256 amount, uint256 interestRateMode, address onBehalfOf) external returns (uint256); }

/// @title AmphoraAutoYield
/// @notice Two keeper jobs for lenders who hold ERC-4626 vault shares (Morpho vaults):
///  - auto-yield: move a lender's position to the vault with the best rate, only between vaults the lender listed
///    themselves, same asset, at most once per cooldown;
///  - auto-repay: every so often, take only the interest a position earned (the value above the lender's own
///    baseline) and use it to repay their Morpho or HyperLend / HypurrFi loan in the same asset.
/// @dev The lender approves this contract on their vault shares. Every action is for that lender only: shares are
/// redeemed from them and deposited back to them, or yield is withdrawn and repaid on their own loan; any
/// remainder goes back to them. The keeper chooses when, never where to (lists and loans are the lender's).
contract AmphoraAutoYield {
    // ---- reentrancy lock (transient storage, EIP-1153) -----------------------------------------------------------
    // Every external entry point holds the lock for its whole call, so a token, router or vault called during a run can
    // never re-enter any other entry point. (Flash-loan callbacks keep their own caller and in-run checks.)
    error Reentrancy();
    modifier nonReentrant() { _enter(); _; _exit(); }
    function _enter() private { uint256 l; assembly { l := tload(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae) } if (l != 0) revert Reentrancy(); assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 1) } }
    function _exit() private { assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 0) } }

    IMorpho public immutable MORPHO;
    address public keeper;
    address public owner;

    uint256 public constant MIN_COOLDOWN = 1 days;
    /// @notice Max value lost moving between vaults (rounding, a vault's own entry/exit), in bps.
    uint256 public constant MAX_MOVE_LOSS_BPS = 20;

    struct YieldCfg { uint64 cooldown; uint64 lastMove; }
    mapping(address => YieldCfg) public yieldCfg;
    mapping(address => mapping(address => bool)) public allowedVault;

    enum Target { None, Morpho, Aave }
    struct RepayCfg { address vault; uint256 baseline; uint256 minHarvest; uint64 every; uint64 last; Target kind; address pool; }
    mapping(address => RepayCfg) public repayCfg;
    mapping(address => MarketParams) private repayMarket;
    mapping(address => bool) public allowedPool;

    error NotKeeper();
    error NotOwner();
    error VaultNotAllowed();
    error AssetMismatch();
    error TooSoon();
    error MoveLoss(uint256 got, uint256 min);
    error NothingToHarvest();
    error BadConfig();

    event VaultsSet(address indexed user, address[] vaults, bool allowed);
    event Moved(address indexed user, address indexed from, address indexed to, uint256 assets);
    event RepaySet(address indexed user, address vault, Target kind, uint256 baseline);
    event Harvested(address indexed user, address indexed vault, uint256 yieldAssets, uint256 repaid);

    constructor(IMorpho morpho, address keeper_) {
        require(address(morpho) != address(0) && keeper_ != address(0), "zero address");
        MORPHO = morpho; keeper = keeper_; owner = msg.sender;
    }

    function setKeeper(address k) external nonReentrant { if (msg.sender != owner) revert NotOwner(); require(k != address(0), "zero"); keeper = k; }
    // ---- ownership (two steps, so a mistyped address can never lock the contract) --------------------------------
    address public pendingOwner;
    event OwnershipTransferStarted(address indexed from, address indexed to);
    event OwnershipTransferred(address indexed from, address indexed to);

    /// @notice Step 1 of 2: propose a new owner (or address(0) to cancel). Nothing changes until they accept.
    function transferOwnership(address o) external { if (msg.sender != owner) revert NotOwner(); pendingOwner = o; emit OwnershipTransferStarted(owner, o); }

    /// @notice Step 2 of 2: the proposed owner takes over.
    function acceptOwnership() external {
        if (msg.sender != pendingOwner || msg.sender == address(0)) revert NotOwner();
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }
    function allowPool(address pool, bool ok) external nonReentrant { if (msg.sender != owner) revert NotOwner(); allowedPool[pool] = ok; }

    // ---- lender: auto-yield ---------------------------------------------------------------------------------
    function setVaults(address[] calldata vaults, bool allowed, uint64 cooldown) external nonReentrant {
        if (cooldown < MIN_COOLDOWN) revert BadConfig();
        for (uint256 i; i < vaults.length; i++) allowedVault[msg.sender][vaults[i]] = allowed;
        yieldCfg[msg.sender].cooldown = cooldown;
        emit VaultsSet(msg.sender, vaults, allowed);
    }

    /// @notice Keeper: move `shares` of `from` (all of them when 0) into `to`, for `user`.
    function rebalance(address user, address from, address to, uint256 shares) external nonReentrant {
        if (msg.sender != keeper) revert NotKeeper();
        if (!allowedVault[user][from] || !allowedVault[user][to] || from == to) revert VaultNotAllowed();
        address asset = IERC4626(from).asset();
        if (IERC4626(to).asset() != asset) revert AssetMismatch();
        YieldCfg memory c = yieldCfg[user];
        if (block.timestamp < uint256(c.lastMove) + c.cooldown) revert TooSoon();
        yieldCfg[user].lastMove = uint64(block.timestamp);
        if (shares == 0) shares = IERC4626(from).balanceOf(user);
        uint256 assets = IERC4626(from).redeem(shares, address(this), user);
        _approve(asset, to, assets);
        uint256 got = IERC4626(to).convertToAssets(IERC4626(to).deposit(assets, user));
        uint256 min = (assets * (10_000 - MAX_MOVE_LOSS_BPS)) / 10_000;
        if (got < min) revert MoveLoss(got, min);
        emit Moved(user, from, to, assets);
    }

    // ---- lender: auto-repay ---------------------------------------------------------------------------------
    /// @param baseline Vault value (assets) treated as principal; only value above it is ever taken.
    /// @param minHarvest Smallest yield worth a transaction. @param every Seconds between harvests (≥ 1 day).
    function setRepayMorpho(address vault, MarketParams calldata m, uint256 baseline, uint256 minHarvest, uint64 every) external nonReentrant {
        if (IERC4626(vault).asset() != m.loanToken || every < MIN_COOLDOWN) revert BadConfig();
        repayCfg[msg.sender] = RepayCfg(vault, baseline, minHarvest, every, 0, Target.Morpho, address(0));
        repayMarket[msg.sender] = m;
        emit RepaySet(msg.sender, vault, Target.Morpho, baseline);
    }
    function setRepayAave(address vault, address pool, uint256 baseline, uint256 minHarvest, uint64 every) external nonReentrant {
        if (!allowedPool[pool] || every < MIN_COOLDOWN) revert BadConfig();
        repayCfg[msg.sender] = RepayCfg(vault, baseline, minHarvest, every, 0, Target.Aave, pool);
        emit RepaySet(msg.sender, vault, Target.Aave, baseline);
    }
    function cancelRepay() external nonReentrant { delete repayCfg[msg.sender]; delete repayMarket[msg.sender]; }

    function harvestable(address user) public view returns (uint256) {
        RepayCfg memory c = repayCfg[user];
        if (c.kind == Target.None) return 0;
        uint256 v = IERC4626(c.vault).convertToAssets(IERC4626(c.vault).balanceOf(user));
        return v > c.baseline ? v - c.baseline : 0;
    }

    /// @notice Keeper: withdraw `user`'s yield from their vault and repay their loan with it.
    function harvestToRepay(address user) external nonReentrant {
        if (msg.sender != keeper) revert NotKeeper();
        RepayCfg memory c = repayCfg[user];
        if (c.kind == Target.None) revert BadConfig();
        if (block.timestamp < uint256(c.last) + c.every) revert TooSoon();
        uint256 y = harvestable(user);
        if (y == 0 || y < c.minHarvest) revert NothingToHarvest();
        repayCfg[user].last = uint64(block.timestamp);
        address asset = IERC4626(c.vault).asset();
        IERC4626(c.vault).withdraw(y, address(this), user);
        uint256 repaid;
        if (c.kind == Target.Morpho) repaid = _repayMorpho(user, y);
        else {
            _approve(asset, c.pool, y);
            repaid = IAavePoolRepay(c.pool).repay(asset, y, 2, user);
            _approve(asset, c.pool, 0);
        }
        _sweep(asset, user);
        emit Harvested(user, c.vault, y, repaid);
    }

    function _repayMorpho(address user, uint256 y) private returns (uint256 repaid) {
        MarketParams memory m = repayMarket[user];
        bytes32 id = keccak256(abi.encode(m));
        MORPHO.accrueInterest(m);
        (, uint128 shares, ) = MORPHO.position(id, user);
        if (shares == 0) return 0;
        (, , uint128 tba, uint128 tbs, , ) = MORPHO.market(id);
        uint256 debt = (uint256(shares) * (uint256(tba) + 1) + (uint256(tbs) + 1e6) - 1) / (uint256(tbs) + 1e6);
        _approve(m.loanToken, address(MORPHO), y);
        // Repay by shares (rounded down) so a partial repay never asks for more than `y`.
        uint256 sh = y >= debt ? shares : (y * (uint256(tbs) + 1e6)) / (uint256(tba) + 1);
        (repaid, ) = MORPHO.repay(m, 0, sh, user, "");
        _approve(m.loanToken, address(MORPHO), 0);
    }

    function _approve(address token, address spender, uint256 amount) private {
        (bool ok, bytes memory r) = token.call(abi.encodeCall(IERC20.approve, (spender, amount)));
        if (!ok || (r.length != 0 && !abi.decode(r, (bool)))) {
            (ok, r) = token.call(abi.encodeCall(IERC20.approve, (spender, 0)));
            require(ok && (r.length == 0 || abi.decode(r, (bool))), "approve 0");
            (ok, r) = token.call(abi.encodeCall(IERC20.approve, (spender, amount)));
            require(ok && (r.length == 0 || abi.decode(r, (bool))), "approve");
        }
    }
    function _sweep(address token, address to) private {
        uint256 b = IERC20(token).balanceOf(address(this));
        if (b == 0) return;
        (bool ok, bytes memory r) = token.call(abi.encodeCall(IERC20.transfer, (to, b)));
        require(ok && (r.length == 0 || abi.decode(r, (bool))), "sweep");
    }
}
