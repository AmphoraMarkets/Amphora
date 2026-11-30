// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IMorpho, IERC20, MarketParams} from "./AmphoraMorphoSwap.sol";
import {IAaveRefiPool, IRefiDataProvider, MorphoMarketState, IIrm, IMorphoOracle} from "./AmphoraAutoRefi.sol";

/// @title AmphoraRateOrder
/// @notice Borrow limit orders: "borrow X against Y when the rate is at most R". A keeper fills an order once the
/// chosen lender's variable rate, read *after* the borrow from the lender's own rate model, is at or under R.
/// @dev The borrower approves their collateral to this contract and lets it borrow for them (Morpho authorization or
/// Aave credit delegation). A fill pulls exactly the order's collateral, supplies it for the borrower and borrows
/// exactly the order's amount to the borrower; the new loan must keep a safety margin (Aave health ≥ 1.25, Morpho debt ≤
/// 90% of LLTV). Orders expire and can be cancelled; each fills at most once.
contract AmphoraRateOrder {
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

    uint256 public constant MIN_AAVE_HF = 1.25e18;
    uint256 public constant MORPHO_LTV_MARGIN_BPS = 9000;

    struct Order { address user; bool morpho; bool open; uint64 expiry; address pool; address coll; address debt; uint256 collAmount; uint256 borrowAmount; uint256 maxRate; }
    Order[] public orders;
    mapping(uint256 => MarketParams) private market;

    error NotKeeper();
    error NotOwner();
    error NotYours();
    error Closed();
    error Expired();
    error PoolNotAllowed();
    error RateTooHigh(uint256 rate, uint256 max);
    error Unsafe();
    error BadOrder();

    event Placed(uint256 indexed id, address indexed user, bool morpho, uint256 collAmount, uint256 borrowAmount, uint256 maxRate, uint64 expiry);
    event Cancelled(uint256 indexed id);
    event Filled(uint256 indexed id, address indexed user, uint256 rate);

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
    function count() external view returns (uint256) { return orders.length; }
    function marketOf(uint256 id) external view returns (MarketParams memory) { return market[id]; }

    /// @param maxRate APR cap (1e18 = 100%).
    function placeMorpho(MarketParams calldata m, uint256 collAmount, uint256 borrowAmount, uint256 maxRate, uint64 expiry) external nonReentrant returns (uint256 id) {
        if (collAmount == 0 || borrowAmount == 0 || maxRate == 0 || expiry <= block.timestamp) revert BadOrder();
        id = orders.length;
        orders.push(Order(msg.sender, true, true, expiry, address(0), m.collateralToken, m.loanToken, collAmount, borrowAmount, maxRate));
        market[id] = m;
        emit Placed(id, msg.sender, true, collAmount, borrowAmount, maxRate, expiry);
    }
    function placeAave(address pool, address coll, address debt, uint256 collAmount, uint256 borrowAmount, uint256 maxRate, uint64 expiry) external nonReentrant returns (uint256 id) {
        if (dataProvider[pool] == address(0)) revert PoolNotAllowed();
        if (collAmount == 0 || borrowAmount == 0 || maxRate == 0 || expiry <= block.timestamp) revert BadOrder();
        id = orders.length;
        orders.push(Order(msg.sender, false, true, expiry, pool, coll, debt, collAmount, borrowAmount, maxRate));
        emit Placed(id, msg.sender, false, collAmount, borrowAmount, maxRate, expiry);
    }
    function cancel(uint256 id) external nonReentrant {
        if (orders[id].user != msg.sender) revert NotYours();
        orders[id].open = false;
        emit Cancelled(id);
    }

    function rateOf(uint256 id) public view returns (uint256) {
        Order memory o = orders[id];
        if (o.morpho) {
            MarketParams memory m = market[id];
            (uint128 a, uint128 b, uint128 c, uint128 d, uint128 e, uint128 f) = MORPHO.market(keccak256(abi.encode(m)));
            return IIrm(m.irm).borrowRateView(m, MorphoMarketState(a, b, c, d, e, f)) * 365 days;
        }
        (, , , , , , uint256 vr, , , , , ) = IRefiDataProvider(dataProvider[o.pool]).getReserveData(o.debt);
        return vr / 1e9;
    }

    /// @notice Keeper: fill an order whose rate, after the borrow, is at or under its cap.
    function fill(uint256 id) external nonReentrant {
        if (msg.sender != keeper) revert NotKeeper();
        Order memory o = orders[id];
        if (!o.open) revert Closed();
        if (block.timestamp > o.expiry) revert Expired();
        orders[id].open = false;
        _pull(o.coll, o.user, o.collAmount);
        if (o.morpho) {
            MarketParams memory m = market[id];
            _approve(o.coll, address(MORPHO), o.collAmount);
            MORPHO.supplyCollateral(m, o.collAmount, o.user, "");
            MORPHO.borrow(m, o.borrowAmount, 0, o.user, o.user);
            _morphoSafe(m, o.user);
        } else {
            _approve(o.coll, o.pool, o.collAmount);
            IAaveRefiPool(o.pool).supply(o.coll, o.collAmount, o.user, 0);
            _approve(o.coll, o.pool, 0);
            IAaveRefiPool(o.pool).borrow(o.debt, o.borrowAmount, 2, 0, o.user);
            _pushAll(o.debt, o.user);
            (, , , , , uint256 hf) = IAaveRefiPool(o.pool).getUserAccountData(o.user);
            if (hf < MIN_AAVE_HF) revert Unsafe();
        }
        uint256 r = rateOf(id);
        if (r > o.maxRate) revert RateTooHigh(r, o.maxRate);
        emit Filled(id, o.user, r);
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
    function _pushAll(address token, address to) private {
        uint256 b = IERC20(token).balanceOf(address(this));
        if (b == 0) return;
        (bool ok, bytes memory r) = token.call(abi.encodeCall(IERC20.transfer, (to, b)));
        require(ok && (r.length == 0 || abi.decode(r, (bool))), "push");
    }
}
