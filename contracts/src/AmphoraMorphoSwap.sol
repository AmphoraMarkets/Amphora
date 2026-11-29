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
}

/// @title AmphoraMorphoSwap
/// @notice Moves a whole Morpho Blue borrow position to a market with a different collateral token in one transaction,
/// using Morpho's free flash loan: repay the old debt, withdraw the old collateral, swap it through the KyberSwap router,
/// supply the new collateral and borrow the same loan token on the new market to close the flash loan.
/// @dev The caller must first `Morpho.setAuthorization(this, true)` and should revoke it afterwards. Every Morpho action
/// is done on behalf of `msg.sender` of `swapCollateral` only, the contract keeps no balances between transactions,
/// and Morpho itself enforces the destination market's health check on the borrow.
contract AmphoraMorphoSwap {
    IMorpho public immutable MORPHO;
    /// @notice The only contract the swap calldata may be sent to (KyberSwap MetaAggregationRouterV2).
    address public immutable ROUTER;

    /// @dev The user of the swap in progress; zero outside of `swapCollateral`.
    address private user;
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

    event CollateralSwapped(address indexed user, bytes32 indexed fromMarket, bytes32 indexed toMarket, uint256 collateralIn, uint256 collateralOut, uint256 debt);

    constructor(IMorpho morpho, address router) {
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
    function swapCollateral(MarketParams calldata src, MarketParams calldata dst, bytes calldata swapData, uint256 minCollateralOut) external {
        if (user != address(0)) revert Busy();
        if (src.loanToken != dst.loanToken) revert LoanTokenMismatch();
        if (src.collateralToken == dst.collateralToken) revert SameCollateral();

        MORPHO.accrueInterest(src);
        (, uint128 shares, ) = MORPHO.position(id(src), msg.sender);
        if (shares == 0) revert NoDebt();
        (, , uint128 totalBorrowAssets, uint128 totalBorrowShares, , ) = MORPHO.market(id(src));
        // Debt rounded up, as Morpho does when repaying by shares (virtual shares 1e6, virtual assets 1).
        uint256 debt = (uint256(shares) * (uint256(totalBorrowAssets) + 1) + (uint256(totalBorrowShares) + 1e6) - 1) / (uint256(totalBorrowShares) + 1e6);

        user = msg.sender;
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

    /// @notice Morpho flash-loan callback. Only reachable while `swapCollateral` is running for `user`.
    function onMorphoFlashLoan(uint256 assets, bytes calldata data) external {
        if (msg.sender != address(MORPHO)) revert NotMorpho();
        address u = user;
        if (u == address(0)) revert NotActive();
        uint256 shares = abi.decode(data, (uint256));
        MarketParams memory src = srcM;
        MarketParams memory dst = dstM;

        // 1. Close the old debt by shares so no dust is left, then free all of its collateral to this contract.
        IERC20(src.loanToken).approve(address(MORPHO), assets);
        MORPHO.repay(src, 0, shares, u, "");
        (, , uint128 coll) = MORPHO.position(id(src), u);
        MORPHO.withdrawCollateral(src, coll, u, address(this));

        // 2. Swap the old collateral for the new one through the fixed router.
        IERC20(src.collateralToken).approve(ROUTER, coll);
        (bool ok, ) = ROUTER.call(route);
        if (!ok) revert SwapFailed();
        IERC20(src.collateralToken).approve(ROUTER, 0);
        uint256 out = IERC20(dst.collateralToken).balanceOf(address(this));
        if (out < minOut) revert TooLittleOut(out, minOut);

        // 3. Open the new position for the user and borrow exactly the flash-loaned amount to pay it back.
        IERC20(dst.collateralToken).approve(address(MORPHO), out);
        MORPHO.supplyCollateral(dst, out, u, "");
        MORPHO.borrow(dst, assets, 0, u, address(this));
        IERC20(src.loanToken).approve(address(MORPHO), assets);
        emit CollateralSwapped(u, id(src), id(dst), coll, out, assets);
    }

    function _sweep(address token, address to) private {
        uint256 b = IERC20(token).balanceOf(address(this));
        if (b == 0) return;
        (bool ok, bytes memory r) = token.call(abi.encodeCall(IERC20.transfer, (to, b)));
        require(ok && (r.length == 0 || abi.decode(r, (bool))), "sweep");
    }
}
