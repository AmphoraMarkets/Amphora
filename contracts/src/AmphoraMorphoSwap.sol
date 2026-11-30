// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/// @dev Minimal Morpho Blue surface used here.
struct MarketParams { address loanToken; address collateralToken; address oracle; address irm; uint256 lltv; }

interface IMorpho {
    function position(bytes32 id, address user) external view returns (uint256 supplyShares, uint128 borrowShares, uint128 collateral);
    function market(bytes32 id) external view returns (uint128 totalSupplyAssets, uint128 totalSupplyShares, uint128 totalBorrowAssets, uint128 totalBorrowShares, uint128 lastUpdate, uint128 fee);
    function accrueInterest(MarketParams memory marketParams) external;
    function flashLoan(address token, uint256 assets, bytes calldata data) external;
    function repay(MarketParams memory marketParams, uint256 assets, uint256 shares, address onBehalf, bytes calldata data) external returns (uint256, uint256);
    function withdrawCollateral(MarketParams memory marketParams, uint256 assets, address onBehalf, address receiver) external;
    function supplyCollateral(MarketParams memory marketParams, uint256 assets, address onBehalf, bytes calldata data) external;
    function borrow(MarketParams memory marketParams, uint256 assets, uint256 shares, address onBehalf, address receiver) external returns (uint256, uint256);
}

interface IERC20 {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
}

/// @title AmphoraMorphoSwap
/// @notice One-transaction Morpho Blue position tools built on Morpho's free flash loan and the KyberSwap router:
/// - `swapCollateral`: move a whole borrow position to a market with another collateral token.
/// - `leverage`: add collateral, flash-borrow the loan token, swap it to more collateral, supply all, borrow to repay.
/// - `close`: flash-repay all debt, withdraw all collateral, swap it to the loan token, repay, return the rest.
/// @dev The caller must first `Morpho.setAuthorization(this, true)` and should revoke it afterwards. Every Morpho action
/// is done on behalf of `msg.sender` of `swapCollateral` only, the contract keeps no balances between transactions,
/// and Morpho itself enforces the destination market's health check on the borrow.
contract AmphoraMorphoSwap {
    // ---- reentrancy lock (transient storage, EIP-1153) -----------------------------------------------------------
    // Every external entry point holds the lock for its whole call, so a token, router or vault called during a run can
    // never re-enter any other entry point. (Flash-loan callbacks keep their own caller and in-run checks.)
    error Reentrancy();
    modifier nonReentrant() { _enter(); _; _exit(); }
    function _enter() private { uint256 l; assembly { l := tload(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae) } if (l != 0) revert Reentrancy(); assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 1) } }
    function _exit() private { assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 0) } }

    IMorpho public immutable MORPHO;
    /// @notice The only contract the swap calldata may be sent to (KyberSwap MetaAggregationRouterV2).
    address public immutable ROUTER;

    enum Op { Swap, Leverage, Close }
    /// @dev The user of the operation in progress; zero outside of an entry point.
    address private user;
    Op private op;
    MarketParams private srcM;
    MarketParams private dstM;
    uint256 private minOut;
    bytes private route;

    error NotMorpho();
    error NotActive();
    error Busy();
    error LoanTokenMismatch();
    error SameCollateral();
    error NoDebt();
    error SwapFailed();
    error TooLittleOut(uint256 got, uint256 min);

    event Leveraged(address indexed user, bytes32 indexed market, uint256 collateralSupplied, uint256 debtAdded);
    event Closed(address indexed user, bytes32 indexed market, uint256 collateralSold, uint256 debtRepaid);
    event CollateralSwapped(address indexed user, bytes32 indexed fromMarket, bytes32 indexed toMarket, uint256 collateralIn, uint256 collateralOut, uint256 debt);

    constructor(IMorpho morpho, address router) {
        require(address(morpho) != address(0) && router != address(0), "zero address");
        MORPHO = morpho;
        ROUTER = router;
    }

    function id(MarketParams memory m) public pure returns (bytes32) {
        return keccak256(abi.encode(m));
    }

    /// @param src The market the position is in now.
    /// @param dst The market to move it to; same loan token, different collateral token.
    /// @param swapData KyberSwap router calldata selling all of `src.collateralToken` (the position's collateral) for
    /// `dst.collateralToken`, with this contract as sender and recipient.
    /// @param minCollateralOut Minimum new collateral to receive, the user's slippage guard.
    function swapCollateral(MarketParams calldata src, MarketParams calldata dst, bytes calldata swapData, uint256 minCollateralOut) external nonReentrant {
        if (user != address(0)) revert Busy();
        if (src.loanToken != dst.loanToken) revert LoanTokenMismatch();
        if (src.collateralToken == dst.collateralToken) revert SameCollateral();
        user = msg.sender; // lock first: no external call happens before the guard is set

        MORPHO.accrueInterest(src);
        (, uint128 shares, ) = MORPHO.position(id(src), msg.sender);
        if (shares == 0) revert NoDebt();
        (, , uint128 totalBorrowAssets, uint128 totalBorrowShares, , ) = MORPHO.market(id(src));
        // Debt rounded up, as Morpho does when repaying by shares (virtual shares 1e6, virtual assets 1).
        uint256 debt = (uint256(shares) * (uint256(totalBorrowAssets) + 1) + (uint256(totalBorrowShares) + 1e6) - 1) / (uint256(totalBorrowShares) + 1e6);

        op = Op.Swap;
        srcM = src;
        dstM = dst;
        minOut = minCollateralOut;
        route = swapData;
        MORPHO.flashLoan(src.loanToken, debt, abi.encode(shares));
        user = address(0);
        delete route;

        // Nothing stays here: return any loan-token or collateral dust to the user.
        _sweep(src.loanToken, msg.sender);
        _sweep(src.collateralToken, msg.sender);
        _sweep(dst.collateralToken, msg.sender);
    }

    /// @param m The market to lever up in.
    /// @param addCollateral Collateral pulled from the caller (needs an ERC-20 approval to this contract); may be 0.
    /// @param borrowAssets Loan-token amount to flash-borrow, swap to collateral and leave as new debt.
    /// @param swapData KyberSwap calldata selling exactly `borrowAssets` of the loan token for the collateral token.
    function leverage(MarketParams calldata m, uint256 addCollateral, uint256 borrowAssets, bytes calldata swapData, uint256 minCollateralOut) external nonReentrant {
        if (user != address(0)) revert Busy();
        user = msg.sender;
        if (addCollateral > 0) _pull(m.collateralToken, msg.sender, addCollateral);
        op = Op.Leverage;
        srcM = m;
        minOut = minCollateralOut;
        route = swapData;
        MORPHO.flashLoan(m.loanToken, borrowAssets, "");
        user = address(0);
        delete route;
        _sweep(m.loanToken, msg.sender);
        _sweep(m.collateralToken, msg.sender);
    }

    /// @param m The market to close.
    /// @param swapData KyberSwap calldata selling the position's entire collateral for the loan token.
    /// @param minLoanOut Minimum loan token from the swap; what is left after repaying is sent to the caller.
    function close(MarketParams calldata m, bytes calldata swapData, uint256 minLoanOut) external nonReentrant {
        if (user != address(0)) revert Busy();
        user = msg.sender;
        MORPHO.accrueInterest(m);
        (, uint128 shares, ) = MORPHO.position(id(m), msg.sender);
        if (shares == 0) revert NoDebt();
        (, , uint128 tba, uint128 tbs, , ) = MORPHO.market(id(m));
        uint256 debt = (uint256(shares) * (uint256(tba) + 1) + (uint256(tbs) + 1e6) - 1) / (uint256(tbs) + 1e6);
        op = Op.Close;
        srcM = m;
        minOut = minLoanOut;
        route = swapData;
        MORPHO.flashLoan(m.loanToken, debt, abi.encode(uint256(shares)));
        user = address(0);
        delete route;
        _sweep(m.loanToken, msg.sender);
        _sweep(m.collateralToken, msg.sender);
    }

    /// @notice Morpho flash-loan callback. Only reachable while one of the entry points is running for `user`.
    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        if (msg.sender != address(MORPHO)) revert NotMorpho();
        address u = user;
        if (u == address(0)) revert NotActive();
        if (op == Op.Leverage) return _leverageCallback(u, assets);
        if (op == Op.Close) return _closeCallback(u, assets, abi.decode(data, (uint256)));
        uint256 shares = abi.decode(data, (uint256));
        MarketParams memory src = srcM;
        MarketParams memory dst = dstM;

        // 1. Close the old debt by shares so no dust is left, then free all of its collateral to this contract.
        _approve(src.loanToken, address(MORPHO), assets);
        MORPHO.repay(src, 0, shares, u, "");
        (, , uint128 coll) = MORPHO.position(id(src), u);
        MORPHO.withdrawCollateral(src, coll, u, address(this));

        // 2. Swap the old collateral for the new one through the fixed router.
        _approve(src.collateralToken, ROUTER, coll);
        (bool ok, ) = ROUTER.call(route);
        if (!ok) revert SwapFailed();
        _approve(src.collateralToken, ROUTER, 0);
        uint256 out = IERC20(dst.collateralToken).balanceOf(address(this));
        if (out < minOut) revert TooLittleOut(out, minOut);

        // 3. Open the new position for the user and borrow exactly the flash-loaned amount to pay it back.
        _approve(dst.collateralToken, address(MORPHO), out);
        MORPHO.supplyCollateral(dst, out, u, "");
        MORPHO.borrow(dst, assets, 0, u, address(this));
        _approve(src.loanToken, address(MORPHO), assets);
        emit CollateralSwapped(u, id(src), id(dst), coll, out, assets);
    }

    function _leverageCallback(address u, uint256 assets) private {
        MarketParams memory m = srcM;
        uint256 before = IERC20(m.collateralToken).balanceOf(address(this));
        _approve(m.loanToken, ROUTER, assets);
        (bool ok, ) = ROUTER.call(route);
        if (!ok) revert SwapFailed();
        _approve(m.loanToken, ROUTER, 0);
        uint256 coll = IERC20(m.collateralToken).balanceOf(address(this));
        // The swap output alone must meet the minimum; `coll` also holds the caller's added collateral.
        if (coll - before < minOut) revert TooLittleOut(coll - before, minOut);
        _approve(m.collateralToken, address(MORPHO), coll);
        MORPHO.supplyCollateral(m, coll, u, "");
        MORPHO.borrow(m, assets, 0, u, address(this));
        _approve(m.loanToken, address(MORPHO), assets);
        emit Leveraged(u, id(m), coll, assets);
    }

    function _closeCallback(address u, uint256 assets, uint256 shares) private {
        MarketParams memory m = srcM;
        _approve(m.loanToken, address(MORPHO), assets);
        MORPHO.repay(m, 0, shares, u, "");
        (, , uint128 coll) = MORPHO.position(id(m), u);
        MORPHO.withdrawCollateral(m, coll, u, address(this));
        uint256 before = IERC20(m.loanToken).balanceOf(address(this));
        _approve(m.collateralToken, ROUTER, coll);
        (bool ok, ) = ROUTER.call(route);
        if (!ok) revert SwapFailed();
        _approve(m.collateralToken, ROUTER, 0);
        uint256 got = IERC20(m.loanToken).balanceOf(address(this)) - before;
        if (got < minOut) revert TooLittleOut(got, minOut);
        // Morpho pulls `assets` back after this returns; the remainder is swept to the user.
        _approve(m.loanToken, address(MORPHO), assets);
        emit Closed(u, id(m), coll, assets);
    }

    /// @dev Approve that tolerates tokens returning nothing and tokens that require a zero allowance first (USDT-style).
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
