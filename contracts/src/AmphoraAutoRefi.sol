// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IMorpho, IERC20, MarketParams} from "./AmphoraMorphoSwap.sol";

interface IAaveRefiPool {
    function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode) external;
    function borrow(address asset, uint256 amount, uint256 interestRateMode, uint16 referralCode, address onBehalfOf) external;
    function repay(address asset, uint256 amount, uint256 interestRateMode, address onBehalfOf) external returns (uint256);
    function withdraw(address asset, uint256 amount, address to) external returns (uint256);
    function getUserAccountData(address user) external view returns (uint256, uint256, uint256, uint256, uint256, uint256 healthFactor);
}
interface IRefiDataProvider {
    function getReserveTokensAddresses(address asset) external view returns (address aToken, address stableDebt, address variableDebt);
    function getReserveData(address asset) external view returns (uint256, uint256, uint256, uint256, uint256, uint256 liquidityRate, uint256 variableBorrowRate, uint256, uint256, uint256, uint256, uint40);
}
struct MorphoMarketState { uint128 totalSupplyAssets; uint128 totalSupplyShares; uint128 totalBorrowAssets; uint128 totalBorrowShares; uint128 lastUpdate; uint128 fee; }
interface IIrm { function borrowRateView(MarketParams memory marketParams, MorphoMarketState memory market) external view returns (uint256); }
interface IMorphoOracle { function price() external view returns (uint256); }

/// @title AmphoraAutoRefi
/// @notice Cross-lender auto-refinance: a keeper moves a borrower's loan (same collateral, same debt token, no swap) to
/// a cheaper lender among HyperLend, HypurrFi and Morpho markets, using Morpho's free flash loan:
///  - `aaveToMorpho`, `morphoToAave`, `aaveToAave`.
/// @dev Opt-in per borrower with their own `minSavingBps`. Enforced here, not by the keeper: the new rate *after* the
/// move is at least `minSavingBps` below the old rate *before* it (both read from the lenders' own rate models), the
/// new loan keeps a safety margin (Aave health ≥ 1.25, Morpho LTV ≤ 90% of LLTV), only whitelisted pools, a cooldown
/// between moves, everything for the borrower only, nothing left here. The borrower grants: Morpho authorization,
/// aToken approval (to move collateral out of an Aave pool) and credit delegation (to borrow on an Aave pool).
contract AmphoraAutoRefi {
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
    mapping(address => address) public dataProvider;

    uint256 public constant MIN_COOLDOWN = 1 days;
    uint256 public constant MIN_AAVE_HF = 1.25e18;
    uint256 public constant MORPHO_LTV_MARGIN_BPS = 9000;
    uint256 private constant YEAR = 365 days;

    struct Cfg { uint16 minSavingBps; uint64 cooldown; uint64 last; bool active; }
    mapping(address => Cfg) public cfg;

    enum Op { AaveToMorpho, MorphoToAave, AaveToAave }
    struct Run { address user; Op op; address fromPool; address toPool; address coll; address debt; uint256 shares; }
    Run private run_;
    MarketParams private mp_;

    error NotKeeper();
    error NotOwner();
    error NotMorpho();
    error NotActive();
    error Busy();
    error Off();
    error TooSoon();
    error PoolNotAllowed();
    error NoDebt();
    error NotCheaper(uint256 oldRate, uint256 newRate);
    error Unsafe();
    error BadConfig();
    error Mismatch();

    event Configured(address indexed user, uint16 minSavingBps, uint64 cooldown, bool active);
    event Refinanced(address indexed user, Op op, address from, address to, uint256 debt, uint256 oldRate, uint256 newRate);

    constructor(IMorpho morpho, address keeper_) {
        require(address(morpho) != address(0) && keeper_ != address(0), "zero address");
        MORPHO = morpho; keeper = keeper_; owner = msg.sender;
    }
    function allowPool(address pool, address dp) external nonReentrant { if (msg.sender != owner) revert NotOwner(); dataProvider[pool] = dp; }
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

    /// @param minSavingBps Smallest APR drop worth a move, in bps of APR (e.g. 75 = 0.75 points). ≥ 10.
    function configure(uint16 minSavingBps, uint64 cooldown, bool active) external nonReentrant {
        if (minSavingBps < 10 || cooldown < MIN_COOLDOWN) revert BadConfig();
        cfg[msg.sender] = Cfg(minSavingBps, cooldown, cfg[msg.sender].last, active);
        emit Configured(msg.sender, minSavingBps, cooldown, active);
    }

    // ---- rates (APR, 1e18) ----------------------------------------------------------------------------------
    function aaveRate(address pool, address asset) public view returns (uint256) {
        (, , , , , , uint256 vr, , , , , ) = IRefiDataProvider(dataProvider[pool]).getReserveData(asset);
        return vr / 1e9; // ray → wad
    }
    function morphoRate(MarketParams memory m) public view returns (uint256) {
        bytes32 i = keccak256(abi.encode(m));
        (uint128 a, uint128 b, uint128 c, uint128 d, uint128 e, uint128 f) = MORPHO.market(i);
        return IIrm(m.irm).borrowRateView(m, MorphoMarketState(a, b, c, d, e, f)) * YEAR;
    }

    // ---- keeper ---------------------------------------------------------------------------------------------
    function aaveToMorpho(address user, address pool, MarketParams calldata dst) external nonReentrant {
        _start(user);
        if (dataProvider[pool] == address(0)) revert PoolNotAllowed();
        uint256 oldRate = aaveRate(pool, dst.loanToken);
        uint256 debt = _aaveDebt(pool, dst.loanToken, user);
        run_ = Run(user, Op.AaveToMorpho, pool, address(0), dst.collateralToken, dst.loanToken, 0);
        mp_ = dst;
        MORPHO.flashLoan(dst.loanToken, debt, "");
        _morphoSafe(dst, user);
        _finish(user, oldRate, morphoRate(dst), pool, address(MORPHO), debt);
    }

    function morphoToAave(address user, MarketParams calldata src, address pool) external nonReentrant {
        _start(user);
        if (dataProvider[pool] == address(0)) revert PoolNotAllowed();
        uint256 oldRate = morphoRate(src);
        MORPHO.accrueInterest(src);
        (, uint128 shares, ) = MORPHO.position(keccak256(abi.encode(src)), user);
        if (shares == 0) revert NoDebt();
        (, , uint128 tba, uint128 tbs, , ) = MORPHO.market(keccak256(abi.encode(src)));
        uint256 debt = (uint256(shares) * (uint256(tba) + 1) + (uint256(tbs) + 1e6) - 1) / (uint256(tbs) + 1e6);
        run_ = Run(user, Op.MorphoToAave, address(0), pool, src.collateralToken, src.loanToken, shares);
        mp_ = src;
        MORPHO.flashLoan(src.loanToken, debt, "");
        _aaveSafe(pool, user);
        _finish(user, oldRate, aaveRate(pool, src.loanToken), address(MORPHO), pool, debt);
    }

    function aaveToAave(address user, address fromPool, address toPool, address coll, address debtToken) external nonReentrant {
        _start(user);
        if (dataProvider[fromPool] == address(0) || dataProvider[toPool] == address(0) || fromPool == toPool) revert PoolNotAllowed();
        uint256 oldRate = aaveRate(fromPool, debtToken);
        uint256 debt = _aaveDebt(fromPool, debtToken, user);
        run_ = Run(user, Op.AaveToAave, fromPool, toPool, coll, debtToken, 0);
        MORPHO.flashLoan(debtToken, debt, "");
        _aaveSafe(toPool, user);
        _finish(user, oldRate, aaveRate(toPool, debtToken), fromPool, toPool, debt);
    }

    function onMorphoFlashLoan(uint256 assets, bytes calldata) external {
        if (msg.sender != address(MORPHO)) revert NotMorpho();
        Run memory r = run_;
        if (r.user == address(0)) revert NotActive();
        uint256 c = r.op == Op.MorphoToAave ? _closeMorpho(r, assets) : _closeAave(r.fromPool, r, assets);
        if (r.op == Op.AaveToMorpho) {
            MarketParams memory m = mp_;
            _approve(r.coll, address(MORPHO), c);
            MORPHO.supplyCollateral(m, c, r.user, "");
            MORPHO.borrow(m, assets, 0, r.user, address(this));
        } else {
            _approve(r.coll, r.toPool, c);
            IAaveRefiPool(r.toPool).supply(r.coll, c, r.user, 0);
            _approve(r.coll, r.toPool, 0);
            IAaveRefiPool(r.toPool).borrow(r.debt, assets, 2, 0, r.user);
        }
        _approve(r.debt, address(MORPHO), assets);
    }

    // ---- internals ------------------------------------------------------------------------------------------
    function _start(address user) private {
        if (msg.sender != keeper) revert NotKeeper();
        if (run_.user != address(0)) revert Busy();
        Cfg memory c = cfg[user];
        if (!c.active) revert Off();
        if (block.timestamp < uint256(c.last) + c.cooldown) revert TooSoon();
        cfg[user].last = uint64(block.timestamp);
    }
    function _finish(address user, uint256 oldRate, uint256 newRate, address from, address to, uint256 debt) private {
        if (newRate + uint256(cfg[user].minSavingBps) * 1e14 > oldRate) revert NotCheaper(oldRate, newRate);
        Run memory r = run_;
        delete run_; delete mp_;
        _sweep(r.debt, user); _sweep(r.coll, user);
        emit Refinanced(user, r.op, from, to, debt, oldRate, newRate);
    }
    function _aaveDebt(address pool, address asset, address user) private view returns (uint256 d) {
        (, , address v) = IRefiDataProvider(dataProvider[pool]).getReserveTokensAddresses(asset);
        d = IERC20(v).balanceOf(user);
        if (d == 0) revert NoDebt();
    }
    function _closeAave(address pool, Run memory r, uint256 assets) private returns (uint256 c) {
        _approve(r.debt, pool, assets);
        IAaveRefiPool(pool).repay(r.debt, assets, 2, r.user);
        _approve(r.debt, pool, 0);
        (address aToken, , ) = IRefiDataProvider(dataProvider[pool]).getReserveTokensAddresses(r.coll);
        _pull(aToken, r.user, IERC20(aToken).balanceOf(r.user));
        c = IAaveRefiPool(pool).withdraw(r.coll, IERC20(aToken).balanceOf(address(this)), address(this));
    }
    function _closeMorpho(Run memory r, uint256 assets) private returns (uint256 c) {
        MarketParams memory m = mp_;
        _approve(r.debt, address(MORPHO), assets);
        MORPHO.repay(m, 0, r.shares, r.user, "");
        (, , uint128 coll) = MORPHO.position(keccak256(abi.encode(m)), r.user);
        MORPHO.withdrawCollateral(m, coll, r.user, address(this));
        c = coll;
    }
    function _aaveSafe(address pool, address user) private view {
        (, , , , , uint256 hf) = IAaveRefiPool(pool).getUserAccountData(user);
        if (hf < MIN_AAVE_HF) revert Unsafe();
    }
    function _morphoSafe(MarketParams memory m, address user) private view {
        bytes32 i = keccak256(abi.encode(m));
        (, uint128 shares, uint128 coll) = MORPHO.position(i, user);
        (, , uint128 tba, uint128 tbs, , ) = MORPHO.market(i);
        uint256 debt = (uint256(shares) * (uint256(tba) + 1) + (uint256(tbs) + 1e6) - 1) / (uint256(tbs) + 1e6);
        uint256 maxDebt = ((uint256(coll) * IMorphoOracle(m.oracle).price()) / 1e36) * m.lltv / 1e18 * MORPHO_LTV_MARGIN_BPS / 10_000;
        if (debt > maxDebt) revert Unsafe();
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
    function _pull(address token, address from, uint256 amount) private {
        (bool ok, bytes memory r) = token.call(abi.encodeCall(IERC20.transferFrom, (from, address(this), amount)));
        require(ok && (r.length == 0 || abi.decode(r, (bool))), "pull");
    }
    function _sweep(address token, address to) private {
        uint256 b = IERC20(token).balanceOf(address(this));
        if (b == 0) return;
        (bool ok, bytes memory r) = token.call(abi.encodeCall(IERC20.transfer, (to, b)));
        require(ok && (r.length == 0 || abi.decode(r, (bool))), "sweep");
    }
}
