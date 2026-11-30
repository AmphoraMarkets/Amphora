// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {MarketParams, IMorpho, IERC20} from "./AmphoraMorphoSwap.sol";

interface IOracleS {
    function price() external view returns (uint256);
}

/// @title AmphoraStops
/// @notice Stop-loss and take-profit for Morpho Blue positions (for example a kHYPE/USDC loop). The borrower stores,
/// on-chain, a stop price and/or a take-profit price for the collateral in the market's own oracle units, plus the
/// worst price they accept for the sale. When the oracle reaches either, Amphora's keeper closes the whole position in
/// one transaction: flash-borrow the debt, repay it, withdraw all collateral, sell it on the fixed router, repay the
/// flash loan and send the rest, in the loan token, to the borrower.
/// @dev Needs `Morpho.setAuthorization(this, true)`. Enforced here, not by the keeper: the trigger against the oracle,
/// the sale price against the oracle minus the borrower's slippage, the whole position closing, keeper-only runs and
/// no balance left behind. An order is used once.
contract AmphoraStops {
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

    uint256 public constant MAX_SLIPPAGE_BPS = 500;

    struct Order { uint256 stopPrice; uint256 takePrice; uint16 slippageBps; bool active; }
    /// @notice user => market id => order. Prices are the market oracle's price (loan per collateral, 1e36 scale).
    mapping(address => mapping(bytes32 => Order)) public orders;

    address private user;
    MarketParams private m_;
    uint256 private shares_;
    uint256 private minOut_;
    bytes private route;

    error NotKeeper();
    error NotOwner();
    error NotMorpho();
    error NotActive();
    error Busy();
    error BadOrder();
    error NoOrder();
    error NotTriggered(uint256 price);
    error NoDebt();
    error SwapFailed();
    error TooLittleOut(uint256 got, uint256 min);

    event OrderSet(address indexed user, bytes32 indexed market, uint256 stopPrice, uint256 takePrice, uint16 slippageBps);
    event OrderCancelled(address indexed user, bytes32 indexed market);
    event Executed(address indexed user, bytes32 indexed market, bool takeProfit, uint256 price, uint256 collateralSold, uint256 debtRepaid, uint256 returned);

    constructor(IMorpho morpho, address router, address keeper_) {
        require(address(morpho) != address(0) && router != address(0) && keeper_ != address(0), "zero address");
        MORPHO = morpho;
        ROUTER = router;
        keeper = keeper_;
        owner = msg.sender;
    }

    function id(MarketParams memory m) public pure returns (bytes32) { return keccak256(abi.encode(m)); }

    /// @param stopPrice Close when the oracle price is at or below this (0 = no stop).
    /// @param takePrice Close when the oracle price is at or above this (0 = no take-profit).
    function setOrder(MarketParams calldata m, uint256 stopPrice, uint256 takePrice, uint16 slippageBps) external nonReentrant {
        if ((stopPrice == 0 && takePrice == 0) || (takePrice != 0 && takePrice <= stopPrice) || slippageBps == 0 || slippageBps > MAX_SLIPPAGE_BPS) revert BadOrder();
        bytes32 i = id(m);
        orders[msg.sender][i] = Order(stopPrice, takePrice, slippageBps, true);
        emit OrderSet(msg.sender, i, stopPrice, takePrice, slippageBps);
    }

    function cancel(bytes32 market) external nonReentrant {
        delete orders[msg.sender][market];
        emit OrderCancelled(msg.sender, market);
    }

    /// @notice True when `u`'s order on `m` would trigger at the current oracle price.
    function triggered(MarketParams calldata m, address u) external view returns (bool) {
        Order memory o = orders[u][id(m)];
        if (!o.active) return false;
        uint256 p = IOracleS(m.oracle).price();
        return (o.stopPrice != 0 && p <= o.stopPrice) || (o.takePrice != 0 && p >= o.takePrice);
    }

    /// @param swapData Router calldata selling the position's whole collateral for the loan token, to this contract.
    function execute(MarketParams calldata m, address u, bytes calldata swapData) external nonReentrant {
        if (msg.sender != keeper) revert NotKeeper();
        if (user != address(0)) revert Busy();
        user = u; // lock before any external call
        bytes32 i = id(m);
        Order memory o = orders[u][i];
        if (!o.active) revert NoOrder();
        uint256 p = IOracleS(m.oracle).price();
        bool take = o.takePrice != 0 && p >= o.takePrice;
        if (!take && !(o.stopPrice != 0 && p <= o.stopPrice)) revert NotTriggered(p);
        delete orders[u][i]; // one use

        MORPHO.accrueInterest(m);
        (, uint128 shares, uint128 coll) = MORPHO.position(i, u);
        if (shares == 0) revert NoDebt();
        (, , uint128 tba, uint128 tbs, , ) = MORPHO.market(i);
        uint256 debt = (uint256(shares) * (uint256(tba) + 1) + (uint256(tbs) + 1e6) - 1) / (uint256(tbs) + 1e6);
        m_ = m;
        shares_ = shares;
        minOut_ = ((uint256(coll) * p) / 1e36) * (10_000 - o.slippageBps) / 10_000;
        route = swapData;
        uint256 before = IERC20(m.loanToken).balanceOf(address(this));
        MORPHO.flashLoan(m.loanToken, debt, "");
        user = address(0);
        delete route;
        uint256 left = IERC20(m.loanToken).balanceOf(address(this)) - before;
        _sweep(m.loanToken, u);
        _sweep(m.collateralToken, u);
        emit Executed(u, i, take, p, coll, debt, left);
    }

    function onMorphoFlashLoan(uint256 assets, bytes calldata) external {
        if (msg.sender != address(MORPHO)) revert NotMorpho();
        address u = user;
        if (u == address(0)) revert NotActive();
        MarketParams memory m = m_;
        _approve(m.loanToken, address(MORPHO), assets);
        MORPHO.repay(m, 0, shares_, u, "");
        (, , uint128 coll) = MORPHO.position(id(m), u);
        MORPHO.withdrawCollateral(m, coll, u, address(this));
        uint256 before = IERC20(m.loanToken).balanceOf(address(this));
        _approve(m.collateralToken, ROUTER, coll);
        (bool ok, ) = ROUTER.call(route);
        if (!ok) revert SwapFailed();
        _approve(m.collateralToken, ROUTER, 0);
        uint256 got = IERC20(m.loanToken).balanceOf(address(this)) - before;
        if (got < minOut_ || got < assets) revert TooLittleOut(got, minOut_ > assets ? minOut_ : assets);
        _approve(m.loanToken, address(MORPHO), assets);
    }

    function setKeeper(address k) external nonReentrant { if (msg.sender != owner) revert NotOwner(); require(k != address(0), "zero address"); keeper = k; }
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
