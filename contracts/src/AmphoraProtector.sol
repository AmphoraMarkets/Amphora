// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {MarketParams, IMorpho, IERC20} from "./AmphoraMorphoSwap.sol";

interface IOracle {
    function price() external view returns (uint256);
}

/// @title AmphoraProtector
/// @notice Auto-protect for Morpho Blue borrowers: the borrower sets, on-chain, an LTV at which to act (trigger), the LTV
/// to bring the loan back to (target) and the worst price they accept for the collateral sold (max slippage against
/// the market's own oracle). When the loan reaches the trigger, Amphora's keeper sells just enough collateral to repay
/// debt down to the target, in one transaction, with no liquidation penalty.
/// @dev The borrower must `Morpho.setAuthorization(this, true)`. Every rule is enforced here, not by the keeper:
/// - acts only at or above the trigger LTV, measured with the market's oracle;
/// - the loan must end within ±2 points of the target (no more collateral sold than needed, and enough to matter);
/// - the swap must return at least oracle value × (1 − slippage) for the collateral sold;
/// - only the fixed router can be called, nothing stays in this contract, and only the keeper may run it.
/// Mechanics: flash-borrow the loan token from Morpho, repay the user's debt, withdraw collateral, swap it, and pay the
/// flash loan back; any extra from the swap repays more of the user's debt (or is sent to the user if none is left).
contract AmphoraProtector {
    // ---- reentrancy lock (transient storage, EIP-1153) -----------------------------------------------------------
    // Every external entry point holds the lock for its whole call, so a token, router or vault called during a run can
    // never re-enter any other entry point. (Flash-loan callbacks keep their own caller and in-run checks.)
    error Reentrancy();
    modifier nonReentrant() { _enter(); _; _exit(); }
    function _enter() private { uint256 l; assembly { l := tload(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae) } if (l != 0) revert Reentrancy(); assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 1) } }
    function _exit() private { assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 0) } }

    IMorpho public immutable MORPHO;
    address public immutable ROUTER;
    address public keeper;
    address public owner;

    uint256 public constant BAND_BPS = 200; // ±2 points around the target
    uint256 public constant MAX_SLIPPAGE_BPS = 500;

    struct Config { uint16 triggerBps; uint16 targetBps; uint16 slippageBps; bool active; }
    /// @notice user => market id => protection settings.
    mapping(address => mapping(bytes32 => Config)) public configs;

    struct Run { address user; uint256 shares; uint256 withdraw; uint256 minOut; }
    MarketParams private m_;
    Run private run_;
    bytes private route;

    error NotKeeper();
    error NotOwner();
    error NotMorpho();
    error NotActive();
    error Busy();
    error BadConfig();
    error NotProtected();
    error NotTriggered(uint256 ltvBps, uint256 triggerBps);
    error OutsideTarget(uint256 ltvBps, uint256 targetBps);
    error SwapFailed();
    error TooLittleOut(uint256 got, uint256 min);

    event ProtectionSet(address indexed user, bytes32 indexed market, uint16 triggerBps, uint16 targetBps, uint16 slippageBps);
    event ProtectionCancelled(address indexed user, bytes32 indexed market);
    event Protected(address indexed user, bytes32 indexed market, uint256 ltvBefore, uint256 ltvAfter, uint256 collateralSold, uint256 debtRepaid);

    constructor(IMorpho morpho, address router, address keeper_) {
        require(address(morpho) != address(0) && router != address(0) && keeper_ != address(0), "zero address");
        MORPHO = morpho;
        ROUTER = router;
        keeper = keeper_;
        owner = msg.sender;
    }

    function id(MarketParams memory m) public pure returns (bytes32) { return keccak256(abi.encode(m)); }

    // ---- borrower settings ------------------------------------------------------------------------------------
    /// @param triggerBps LTV (basis points) at which to act; must stay below the market's LLTV.
    /// @param targetBps LTV to return to; at least 5 points below the trigger.
    /// @param slippageBps Worst acceptable price for the collateral sold, against the market oracle (max 5%).
    function setProtection(MarketParams calldata m, uint16 triggerBps, uint16 targetBps, uint16 slippageBps) external nonReentrant {
        uint256 lltvBps = m.lltv / 1e14;
        if (triggerBps >= lltvBps || targetBps + 500 > triggerBps || targetBps < 1000 || slippageBps == 0 || slippageBps > MAX_SLIPPAGE_BPS) revert BadConfig();
        bytes32 i = id(m);
        configs[msg.sender][i] = Config(triggerBps, targetBps, slippageBps, true);
        emit ProtectionSet(msg.sender, i, triggerBps, targetBps, slippageBps);
    }

    function cancel(bytes32 market) external nonReentrant {
        delete configs[msg.sender][market];
        emit ProtectionCancelled(msg.sender, market);
    }

    // ---- keeper -----------------------------------------------------------------------------------------------
    /// @notice Current LTV of `user` in market `m` in basis points (debt / collateral value at the oracle price).
    function ltvBps(MarketParams memory m, address user) public view returns (uint256) {
        (uint256 debt, uint256 collValue) = _state(m, user);
        return collValue == 0 ? type(uint256).max : (debt * 10_000) / collValue;
    }

    /// @param repayAssets Loan token flash-borrowed and repaid first (keeper's estimate of what reaches the target).
    /// @param withdrawCollateral Collateral sold through `swapData` (KyberSwap calldata, this contract as recipient).
    function protect(MarketParams calldata m, address user, uint256 repayAssets, uint256 withdrawCollateral, bytes calldata swapData) external nonReentrant {
        if (msg.sender != keeper) revert NotKeeper();
        if (run_.user != address(0)) revert Busy();
        bytes32 i = id(m);
        Config memory c = configs[user][i];
        if (!c.active) revert NotProtected();
        run_.user = user; // lock before any external call

        MORPHO.accrueInterest(m);
        uint256 before = ltvBps(m, user);
        if (before < c.triggerBps) revert NotTriggered(before, c.triggerBps);

        uint256 flash = _prepare(m, user, i, c.slippageBps, repayAssets, withdrawCollateral);
        route = swapData;
        MORPHO.flashLoan(m.loanToken, flash, "");
        delete run_;
        delete route;

        uint256 afterLtv = ltvBps(m, user);
        if (afterLtv + BAND_BPS < c.targetBps || afterLtv > c.targetBps + BAND_BPS) revert OutsideTarget(afterLtv, c.targetBps);
        _sweep(m.loanToken, user);
        _sweep(m.collateralToken, user);
        emit Protected(user, i, before, afterLtv, withdrawCollateral, flash);
    }

    function onMorphoFlashLoan(uint256 assets, bytes calldata) external {
        if (msg.sender != address(MORPHO)) revert NotMorpho();
        Run memory r = run_;
        if (r.user == address(0)) revert NotActive();
        MarketParams memory m = m_;
        _approve(m.loanToken, address(MORPHO), assets);
        MORPHO.repay(m, 0, r.shares, r.user, "");
        MORPHO.withdrawCollateral(m, r.withdraw, r.user, address(this));

        uint256 before = IERC20(m.loanToken).balanceOf(address(this));
        _approve(m.collateralToken, ROUTER, r.withdraw);
        (bool ok, ) = ROUTER.call(route);
        if (!ok) revert SwapFailed();
        _approve(m.collateralToken, ROUTER, 0);
        uint256 got = IERC20(m.loanToken).balanceOf(address(this)) - before;
        if (got < r.minOut || got < assets) revert TooLittleOut(got, r.minOut > assets ? r.minOut : assets);

        // Anything beyond the flash loan repays more of the user's debt, by assets, up to what is left.
        uint256 extra = got - assets;
        if (extra > 0) {
            bytes32 i = id(m);
            (, uint128 left, ) = MORPHO.position(i, r.user);
            if (left > 0) {
                (, , uint128 tba, uint128 tbs, , ) = MORPHO.market(i);
                uint256 s = (extra * (uint256(tbs) + 1e6)) / (uint256(tba) + 1);
                if (s > left) s = left;
                if (s > 0) {
                    _approve(m.loanToken, address(MORPHO), extra);
                    MORPHO.repay(m, 0, s, r.user, "");
                }
            }
        }
        _approve(m.loanToken, address(MORPHO), assets);
    }

    // ---- admin ------------------------------------------------------------------------------------------------
    function setKeeper(address k) external nonReentrant {
        if (msg.sender != owner) revert NotOwner();
        require(k != address(0), "zero address");
        keeper = k;
    }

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

    // ---- internals --------------------------------------------------------------------------------------------
    /// @dev Stores the run and returns the flash-loan size: the debt value of the shares repaid first.
    function _prepare(MarketParams calldata m, address user, bytes32 i, uint16 slippageBps, uint256 repayAssets, uint256 withdrawCollateral) private returns (uint256) {
        (, , uint128 tba, uint128 tbs, , ) = MORPHO.market(i);
        (, uint128 userShares, ) = MORPHO.position(i, user);
        // Shares worth `repayAssets` (rounded down so we never repay more than borrowed), capped at the user's.
        uint256 shares = (repayAssets * (uint256(tbs) + 1e6)) / (uint256(tba) + 1);
        if (shares > userShares) shares = userShares;
        uint256 value = (withdrawCollateral * IOracle(m.oracle).price()) / 1e36;
        m_ = m;
        run_ = Run(user, shares, withdrawCollateral, (value * (10_000 - slippageBps)) / 10_000);
        return (shares * (uint256(tba) + 1) + (uint256(tbs) + 1e6) - 1) / (uint256(tbs) + 1e6);
    }

    function _state(MarketParams memory m, address user) private view returns (uint256 debt, uint256 collValue) {
        bytes32 i = id(m);
        (, uint128 shares, uint128 coll) = MORPHO.position(i, user);
        (, , uint128 tba, uint128 tbs, , ) = MORPHO.market(i);
        debt = (uint256(shares) * (uint256(tba) + 1) + (uint256(tbs) + 1e6) - 1) / (uint256(tbs) + 1e6);
        collValue = (uint256(coll) * IOracle(m.oracle).price()) / 1e36;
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
