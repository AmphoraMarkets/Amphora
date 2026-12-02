// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import { TokenOps } from "./lib/TokenOps.sol";
import { IPriceFeed } from "./AmphoraMarket.sol";

interface IVault4626 {
    function asset() external view returns (address);
    function balanceOf(address) external view returns (uint256);
    function convertToAssets(uint256 shares) external view returns (uint256);
    function withdraw(uint256 assets, address receiver, address owner) external returns (uint256 shares);
}
interface IWrappedHype {
    function balanceOf(address) external view returns (uint256);
    function withdraw(uint256 amount) external;
}

/// @title AmphoraYieldToHype
/// @notice "Principal stays, interest buys HYPE." A lender keeps a stablecoin deposit in a lending vault (ERC-4626,
/// e.g. a Morpho USDC vault). Every so often the keeper takes only the interest that deposit earned, swaps it to HYPE
/// and sends the HYPE to the lender's wallet. The deposit itself is never touched.
/// @dev How the principal is protected:
///  - the lender sets a baseline (their principal, in vault assets) and it can never be below what the position is
///    worth when set, so on day one there is nothing to take;
///  - only value above the baseline can be withdrawn, at most once per `every` (≥ 1 day);
///  - the swap goes through one fixed router and must pay at least the HyperCore oracle value minus 1.5%, checked here,
///    so a bad route or a keeper-supplied quote cannot give the interest away;
///  - only owner-listed vaults (6-decimal USD stablecoins), and a global cap on enrolled principal during launch.
/// The lender approves this contract on their vault shares and can cancel at any time (and revoke the approval).
contract AmphoraYieldToHype {
    // ---- reentrancy lock (transient storage, EIP-1153) -----------------------------------------------------------
    error Reentrancy();
    modifier nonReentrant() { _enter(); _; _exit(); }
    function _enter() private { uint256 l; assembly { l := tload(0x9c5d1a7f8b3e2c4d6a0f1e2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d) } if (l != 0) revert Reentrancy(); assembly { tstore(0x9c5d1a7f8b3e2c4d6a0f1e2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d, 1) } }
    function _exit() private { assembly { tstore(0x9c5d1a7f8b3e2c4d6a0f1e2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d, 0) } }

    address public immutable ROUTER;
    IPriceFeed public immutable FEED; // HYPE price in raw 6-decimal USD units, scaled 1e18, per whole HYPE
    address public immutable WHYPE;

    uint256 public constant MIN_EVERY = 1 days;
    uint256 public constant MAX_SLIPPAGE_BPS = 150;

    address public keeper;
    address public owner;
    address public pendingOwner;
    /// @notice Most principal (sum of baselines, in 6-decimal USD) that can be enrolled. 0 = no new plans.
    uint256 public cap;
    uint256 public totalBaseline;

    struct Plan { address vault; uint128 baseline; uint128 minHarvest; uint64 every; uint64 last; }
    mapping(address => Plan) public plans;
    mapping(address => bool) public allowedVault;

    error NotKeeper();
    error NotOwner();
    error VaultNotAllowed();
    error BadConfig();
    error OverCap(uint256 total, uint256 cap);
    error NoPlan();
    error TooSoon();
    error NothingToHarvest();
    error StalePrice();
    error SwapFailed();
    error TooLittleOut(uint256 got, uint256 min);

    event PlanSet(address indexed user, address indexed vault, uint256 baseline, uint256 minHarvest, uint64 every);
    event PlanCancelled(address indexed user);
    event Harvested(address indexed user, address indexed vault, uint256 interest, uint256 hypeOut);
    event VaultAllowed(address indexed vault, bool ok);
    event CapSet(uint256 cap);
    event OwnershipTransferStarted(address indexed from, address indexed to);
    event OwnershipTransferred(address indexed from, address indexed to);

    constructor(address router, IPriceFeed feed, address whype, address keeper_, uint256 cap_) {
        require(router != address(0) && address(feed) != address(0) && whype != address(0) && keeper_ != address(0), "zero address");
        ROUTER = router; FEED = feed; WHYPE = whype; keeper = keeper_; owner = msg.sender; cap = cap_;
    }

    receive() external payable { require(msg.sender == WHYPE, "only WHYPE"); }

    // ---- owner -------------------------------------------------------------------------------------------------
    modifier onlyOwner() { if (msg.sender != owner) revert NotOwner(); _; }
    function setKeeper(address k) external onlyOwner { require(k != address(0), "zero"); keeper = k; }
    function setCap(uint256 c) external onlyOwner { cap = c; emit CapSet(c); }
    /// @notice List a vault lenders may use. Its asset must be a 6-decimal USD stablecoin (the oracle check assumes $1).
    function allowVault(address vault, bool ok) external onlyOwner { allowedVault[vault] = ok; emit VaultAllowed(vault, ok); }
    function transferOwnership(address o) external onlyOwner { pendingOwner = o; emit OwnershipTransferStarted(owner, o); }
    function acceptOwnership() external {
        if (msg.sender != pendingOwner || msg.sender == address(0)) revert NotOwner();
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender; pendingOwner = address(0);
    }

    // ---- lender -----------------------------------------------------------------------------------------------
    function valueOf(address user, address vault) public view returns (uint256) {
        return IVault4626(vault).convertToAssets(IVault4626(vault).balanceOf(user));
    }

    /// @param baseline Principal, in vault assets. Raised to the position's value now if lower (0 = "what I have now"),
    /// so nothing is ever harvestable on the day a plan is set. Only value above it is taken.
    /// @param minHarvest Smallest interest worth a swap. @param every Seconds between harvests (≥ 1 day).
    function setPlan(address vault, uint256 baseline, uint256 minHarvest, uint64 every) external nonReentrant {
        if (!allowedVault[vault]) revert VaultNotAllowed();
        uint256 v = valueOf(msg.sender, vault);
        if (baseline < v) baseline = v;
        if (every < MIN_EVERY || baseline == 0 || baseline > type(uint128).max || minHarvest > type(uint128).max) revert BadConfig();
        uint256 total = totalBaseline - plans[msg.sender].baseline + baseline;
        if (total > cap) revert OverCap(total, cap);
        totalBaseline = total;
        plans[msg.sender] = Plan(vault, uint128(baseline), uint128(minHarvest), every, uint64(block.timestamp));
        emit PlanSet(msg.sender, vault, baseline, minHarvest, every);
    }

    function cancel() external nonReentrant {
        totalBaseline -= plans[msg.sender].baseline;
        delete plans[msg.sender];
        emit PlanCancelled(msg.sender);
    }

    function harvestable(address user) public view returns (uint256) {
        Plan memory p = plans[user];
        if (p.vault == address(0)) return 0;
        uint256 v = valueOf(user, p.vault);
        return v > p.baseline ? v - p.baseline : 0;
    }

    /// @notice Smallest HYPE (wei) acceptable for `assets` of interest: oracle value minus MAX_SLIPPAGE_BPS.
    function minHypeFor(uint256 assets) public view returns (uint256) {
        (uint256 price, uint256 at) = FEED.latestPrice();
        if (at == 0 || price == 0) revert StalePrice();
        return (assets * 1e36 / price) * (10_000 - MAX_SLIPPAGE_BPS) / 10_000;
    }

    // ---- keeper -----------------------------------------------------------------------------------------------
    /// @notice Withdraw `user`'s interest, swap it to HYPE through the fixed router and send it to them.
    /// @param route Router calldata selling exactly the harvested interest for WHYPE, paid to this contract.
    /// @param minOut Extra floor from the keeper's quote; the oracle floor applies regardless.
    function harvest(address user, bytes calldata route, uint256 minOut) external nonReentrant {
        if (msg.sender != keeper) revert NotKeeper();
        Plan memory p = plans[user];
        if (p.vault == address(0)) revert NoPlan();
        if (!allowedVault[p.vault]) revert VaultNotAllowed();
        if (block.timestamp < uint256(p.last) + p.every) revert TooSoon();
        uint256 y = harvestable(user);
        if (y == 0 || y < p.minHarvest) revert NothingToHarvest();
        plans[user].last = uint64(block.timestamp);

        address asset = IVault4626(p.vault).asset();
        IVault4626(p.vault).withdraw(y, address(this), user);

        uint256 floor = minHypeFor(y);
        if (minOut > floor) floor = minOut;
        uint256 before = IWrappedHype(WHYPE).balanceOf(address(this));
        TokenOps.approve(asset, ROUTER, y);
        (bool ok, ) = ROUTER.call(route);
        if (!ok) revert SwapFailed();
        TokenOps.approve(asset, ROUTER, 0);
        uint256 got = IWrappedHype(WHYPE).balanceOf(address(this)) - before;
        if (got < floor) revert TooLittleOut(got, floor);

        // Deliver native HYPE; if the wallet cannot take it, deliver WHYPE instead.
        IWrappedHype(WHYPE).withdraw(got);
        (bool sent, ) = user.call{ value: got }("");
        if (!sent) {
            (bool wrapped, ) = WHYPE.call{ value: got }(abi.encodeWithSignature("deposit()"));
            require(wrapped, "rewrap");
            TokenOps.sweep(WHYPE, user, "whype");
        }
        // Any interest the route did not spend goes to the lender's wallet, never back to the contract.
        TokenOps.sweep(asset, user, "rest");
        emit Harvested(user, p.vault, y, got);
    }
}
