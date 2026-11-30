// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IMorpho, IERC20, MarketParams} from "./AmphoraMorphoSwap.sol";

interface IAaveLendingPool {
    function repay(address asset, uint256 amount, uint256 interestRateMode, address onBehalfOf) external returns (uint256);
    function borrow(address asset, uint256 amount, uint256 interestRateMode, uint16 referralCode, address onBehalfOf) external;
    function withdraw(address asset, uint256 amount, address to) external returns (uint256);
}
interface IFelixOpen {
    function openTrove(address owner, uint256 ownerIndex, uint256 collAmount, uint256 boldAmount, uint256 upperHint, uint256 lowerHint, uint256 annualInterestRate, uint256 maxUpfrontFee, address addManager, address removeManager, address receiver) external returns (uint256);
}
interface IAaveDataProvider { function getReserveTokensAddresses(address asset) external view returns (address aToken, address stableDebt, address variableDebt); }

/// @title AmphoraMigrator
/// @notice One-transaction loan moves, all funded by Morpho's free flash loan and swapped through the fixed KyberSwap
/// router:
///  - `morphoDebtSwap`: keep the collateral, change what the loan is owed in (e.g. USDC → USDT0) by moving it to a
///    Morpho market with the same collateral and another loan token;
///  - `aaveDebtSwap`: the same inside one HyperLend / HypurrFi pool (repay the old debt, borrow the new one);
///  - `aaveToMorpho`: move a whole HyperLend / HypurrFi loan (one collateral, one debt asset) into a Morpho market;
///  - `morphoToFelix` / `aaveToFelix`: move a Morpho or HyperLend / HypurrFi loan into a new Felix trove owned by the
///    caller, at the interest rate they pick, borrowing feUSD and swapping it to repay the old debt.
/// @dev Approvals the caller gives first, all revocable: `Morpho.setAuthorization(this, true)` for Morpho legs,
/// `variableDebtToken.approveDelegation(this, amount)` for borrowing the new Aave debt, and an aToken approval for
/// moving Aave collateral. Every action is on behalf of `msg.sender` only, the new debt is capped by the caller's own
/// `maxBorrow` (their slippage guard), the old debt must be fully covered by the swap or the whole call reverts, and
/// nothing stays in the contract: any surplus goes back to the caller.
contract AmphoraMigrator {
    IMorpho public immutable MORPHO;
    address public immutable ROUTER;
    address public owner;
    /// @notice Whitelisted Aave-fork pools and their data providers (HyperLend, HypurrFi).
    mapping(address => address) public dataProvider;

    /// @notice Whitelisted Felix branches: BorrowerOperations and the branch collateral token.
    struct FelixBranch { address bo; address coll; }
    mapping(uint256 => FelixBranch) public felixBranch;
    /// @param branch Felix branch id. @param ownerIndex An unused trove index of the caller. @param bold feUSD to borrow.
    struct FelixParams { uint256 branch; uint256 ownerIndex; uint256 bold; uint256 rate; uint256 maxFee; }
    FelixParams private fp_;

    enum Op { MorphoDebt, AaveDebt, AaveToMorpho, MorphoToFelix, AaveToFelix }
    struct Run { address user; Op op; address pool; address oldDebt; address newDebt; address coll; uint256 maxBorrow; uint256 shares; }
    Run private run_;
    MarketParams private srcM;
    MarketParams private dstM;
    bytes private route;

    error NotOwner();
    error NotMorpho();
    error NotActive();
    error Busy();
    error PoolNotAllowed();
    error SameToken();
    error CollateralMismatch();
    error NoDebt();
    error SwapFailed();
    error Shortfall(uint256 got, uint256 owed);
    error BranchNotAllowed();

    event DebtSwapped(address indexed user, address indexed venue, address oldDebt, address newDebt, uint256 repaid, uint256 borrowed);
    event Migrated(address indexed user, address indexed pool, bytes32 indexed toMarket, uint256 collateral, uint256 debt);
    event PoolAllowed(address indexed pool, address dataProvider);
    event MovedToFelix(address indexed user, address indexed from, uint256 indexed troveId, uint256 collateral, uint256 bold, uint256 repaid);

    constructor(IMorpho morpho, address router) {
        require(address(morpho) != address(0) && router != address(0), "zero address");
        MORPHO = morpho;
        ROUTER = router;
        owner = msg.sender;
    }

    function allowPool(address pool, address dp) external {
        if (msg.sender != owner) revert NotOwner();
        dataProvider[pool] = dp;
        emit PoolAllowed(pool, dp);
    }
    function allowFelixBranch(uint256 id, address bo, address coll) external {
        if (msg.sender != owner) revert NotOwner();
        felixBranch[id] = FelixBranch(bo, coll);
    }
    function setOwner(address o) external { if (msg.sender != owner) revert NotOwner(); owner = o; }

    function id(MarketParams memory m) public pure returns (bytes32) { return keccak256(abi.encode(m)); }

    // ---- entry points -----------------------------------------------------------------------------------------
    /// @param src The market the loan is in. @param dst Same collateral, the new loan token.
    /// @param maxBorrow New debt to take in `dst.loanToken`; the swap must turn it into the whole old debt.
    /// @param swapData Router calldata selling exactly `maxBorrow` of `dst.loanToken` for `src.loanToken`.
    function morphoDebtSwap(MarketParams calldata src, MarketParams calldata dst, uint256 maxBorrow, bytes calldata swapData) external {
        if (run_.user != address(0)) revert Busy();
        if (src.collateralToken != dst.collateralToken) revert CollateralMismatch();
        if (src.loanToken == dst.loanToken) revert SameToken();
        run_.user = msg.sender;
        MORPHO.accrueInterest(src);
        (, uint128 shares, ) = MORPHO.position(id(src), msg.sender);
        if (shares == 0) revert NoDebt();
        (, , uint128 tba, uint128 tbs, , ) = MORPHO.market(id(src));
        uint256 debt = (uint256(shares) * (uint256(tba) + 1) + (uint256(tbs) + 1e6) - 1) / (uint256(tbs) + 1e6);
        run_.op = Op.MorphoDebt;
        run_.maxBorrow = maxBorrow;
        run_.shares = shares;
        srcM = src;
        dstM = dst;
        route = swapData;
        MORPHO.flashLoan(src.loanToken, debt, "");
        _end(src.loanToken, dst.loanToken, src.collateralToken);
    }

    /// @param pool A whitelisted Aave-fork pool. @param maxBorrow New variable debt in `newDebt` (needs delegation).
    /// @param swapData Router calldata selling exactly `maxBorrow` of `newDebt` for `oldDebt`.
    function aaveDebtSwap(address pool, address oldDebt, address newDebt, uint256 maxBorrow, bytes calldata swapData) external {
        if (run_.user != address(0)) revert Busy();
        address dp = dataProvider[pool];
        if (dp == address(0)) revert PoolNotAllowed();
        if (oldDebt == newDebt) revert SameToken();
        run_.user = msg.sender;
        (, , address vDebt) = IAaveDataProvider(dp).getReserveTokensAddresses(oldDebt);
        uint256 debt = IERC20(vDebt).balanceOf(msg.sender);
        if (debt == 0) revert NoDebt();
        run_.op = Op.AaveDebt;
        run_.pool = pool;
        run_.oldDebt = oldDebt;
        run_.newDebt = newDebt;
        run_.maxBorrow = maxBorrow;
        route = swapData;
        MORPHO.flashLoan(oldDebt, debt, "");
        _end(oldDebt, newDebt, address(0));
    }

    /// @notice Move the caller's `dst.collateralToken` collateral and `dst.loanToken` variable debt from `pool` into
    /// the Morpho market `dst`. No swap: the same tokens, a new lender.
    function aaveToMorpho(address pool, MarketParams calldata dst) external {
        if (run_.user != address(0)) revert Busy();
        address dp = dataProvider[pool];
        if (dp == address(0)) revert PoolNotAllowed();
        run_.user = msg.sender;
        (, , address vDebt) = IAaveDataProvider(dp).getReserveTokensAddresses(dst.loanToken);
        uint256 debt = IERC20(vDebt).balanceOf(msg.sender);
        if (debt == 0) revert NoDebt();
        run_.op = Op.AaveToMorpho;
        run_.pool = pool;
        run_.oldDebt = dst.loanToken;
        run_.coll = dst.collateralToken;
        dstM = dst;
        MORPHO.flashLoan(dst.loanToken, debt, "");
        _end(dst.loanToken, dst.collateralToken, address(0));
    }

    /// @notice Move the caller's Morpho loan into a new Felix trove: collateral must be the branch's collateral.
    /// @param swapData Router calldata selling exactly `p.bold` feUSD for `src.loanToken`.
    function morphoToFelix(MarketParams calldata src, FelixParams calldata p, bytes calldata swapData) external {
        if (run_.user != address(0)) revert Busy();
        FelixBranch memory fb = felixBranch[p.branch];
        if (fb.bo == address(0)) revert BranchNotAllowed();
        if (src.collateralToken != fb.coll) revert CollateralMismatch();
        run_.user = msg.sender;
        MORPHO.accrueInterest(src);
        (, uint128 shares, ) = MORPHO.position(id(src), msg.sender);
        if (shares == 0) revert NoDebt();
        (, , uint128 tba, uint128 tbs, , ) = MORPHO.market(id(src));
        uint256 debt = (uint256(shares) * (uint256(tba) + 1) + (uint256(tbs) + 1e6) - 1) / (uint256(tbs) + 1e6);
        run_.op = Op.MorphoToFelix;
        run_.shares = shares;
        srcM = src;
        fp_ = p;
        route = swapData;
        MORPHO.flashLoan(src.loanToken, debt, "");
        delete fp_;
        _end(src.loanToken, fb.coll, feUsd);
    }

    /// @notice Move the caller's `debtToken` debt and the branch collateral from an Aave-fork pool into a new Felix trove.
    function aaveToFelix(address pool, address debtToken, FelixParams calldata p, bytes calldata swapData) external {
        if (run_.user != address(0)) revert Busy();
        address dp = dataProvider[pool];
        if (dp == address(0)) revert PoolNotAllowed();
        FelixBranch memory fb = felixBranch[p.branch];
        if (fb.bo == address(0)) revert BranchNotAllowed();
        run_.user = msg.sender;
        (, , address vDebt) = IAaveDataProvider(dp).getReserveTokensAddresses(debtToken);
        uint256 debt = IERC20(vDebt).balanceOf(msg.sender);
        if (debt == 0) revert NoDebt();
        run_.op = Op.AaveToFelix;
        run_.pool = pool;
        run_.oldDebt = debtToken;
        run_.coll = fb.coll;
        fp_ = p;
        route = swapData;
        MORPHO.flashLoan(debtToken, debt, "");
        delete fp_;
        _end(debtToken, fb.coll, feUsd);
    }

    /// @dev feUSD address, set once by the owner (the token every Felix branch mints).
    address public feUsd;
    function setFeUsd(address t) external { if (msg.sender != owner) revert NotOwner(); feUsd = t; }

    // ---- flash callback ---------------------------------------------------------------------------------------
    function onMorphoFlashLoan(uint256 assets, bytes calldata) external {
        if (msg.sender != address(MORPHO)) revert NotMorpho();
        Run memory r = run_;
        if (r.user == address(0)) revert NotActive();
        if (r.op == Op.MorphoDebt) _morphoDebt(r, assets);
        else if (r.op == Op.AaveDebt) _aaveDebt(r, assets);
        else if (r.op == Op.AaveToMorpho) _aaveToMorpho(r, assets);
        else _toFelix(r, assets);
    }

    function _morphoDebt(Run memory r, uint256 assets) private {
        MarketParams memory src = srcM;
        MarketParams memory dst = dstM;
        _approve(src.loanToken, address(MORPHO), assets);
        MORPHO.repay(src, 0, r.shares, r.user, "");
        (, , uint128 coll) = MORPHO.position(id(src), r.user);
        MORPHO.withdrawCollateral(src, coll, r.user, address(this));
        _approve(src.collateralToken, address(MORPHO), coll);
        MORPHO.supplyCollateral(dst, coll, r.user, "");
        MORPHO.borrow(dst, r.maxBorrow, 0, r.user, address(this));
        _swapCover(dst.loanToken, src.loanToken, r.maxBorrow, assets);
        emit DebtSwapped(r.user, address(MORPHO), src.loanToken, dst.loanToken, assets, r.maxBorrow);
    }

    function _aaveDebt(Run memory r, uint256 assets) private {
        _approve(r.oldDebt, r.pool, assets);
        IAaveLendingPool(r.pool).repay(r.oldDebt, assets, 2, r.user);
        _approve(r.oldDebt, r.pool, 0);
        IAaveLendingPool(r.pool).borrow(r.newDebt, r.maxBorrow, 2, 0, r.user);
        _swapCover(r.newDebt, r.oldDebt, r.maxBorrow, assets);
        emit DebtSwapped(r.user, r.pool, r.oldDebt, r.newDebt, assets, r.maxBorrow);
    }

    function _aaveToMorpho(Run memory r, uint256 assets) private {
        MarketParams memory dst = dstM;
        _approve(r.oldDebt, r.pool, assets);
        IAaveLendingPool(r.pool).repay(r.oldDebt, assets, 2, r.user);
        _approve(r.oldDebt, r.pool, 0);
        (address aToken, , ) = IAaveDataProvider(dataProvider[r.pool]).getReserveTokensAddresses(r.coll);
        uint256 a = IERC20(aToken).balanceOf(r.user);
        _pull(aToken, r.user, a);
        uint256 got = IAaveLendingPool(r.pool).withdraw(r.coll, IERC20(aToken).balanceOf(address(this)), address(this));
        _approve(r.coll, address(MORPHO), got);
        MORPHO.supplyCollateral(dst, got, r.user, "");
        MORPHO.borrow(dst, assets, 0, r.user, address(this));
        _approve(r.oldDebt, address(MORPHO), assets);
        emit Migrated(r.user, r.pool, id(dst), got, assets);
    }

    /// @dev Close the old loan, put its collateral into a new Felix trove for the user, sell the feUSD for the old debt.
    function _toFelix(Run memory r, uint256 assets) private {
        (uint256 c, address loan) = _closeOld(r, assets);
        uint256 troveId = _openFelix(r.user, c);
        uint256 bold = fp_.bold;
        _swapCover(feUsd, loan, bold, assets);
        emit MovedToFelix(r.user, r.op == Op.MorphoToFelix ? address(MORPHO) : r.pool, troveId, c, bold, assets);
    }

    function _closeOld(Run memory r, uint256 assets) private returns (uint256 c, address loan) {
        if (r.op == Op.MorphoToFelix) {
            MarketParams memory src = srcM;
            loan = src.loanToken;
            _approve(loan, address(MORPHO), assets);
            MORPHO.repay(src, 0, r.shares, r.user, "");
            (, , uint128 coll) = MORPHO.position(id(src), r.user);
            MORPHO.withdrawCollateral(src, coll, r.user, address(this));
            c = coll;
        } else {
            loan = r.oldDebt;
            _approve(loan, r.pool, assets);
            IAaveLendingPool(r.pool).repay(loan, assets, 2, r.user);
            _approve(loan, r.pool, 0);
            (address aToken, , ) = IAaveDataProvider(dataProvider[r.pool]).getReserveTokensAddresses(r.coll);
            _pull(aToken, r.user, IERC20(aToken).balanceOf(r.user));
            c = IAaveLendingPool(r.pool).withdraw(r.coll, IERC20(aToken).balanceOf(address(this)), address(this));
        }
    }

    function _openFelix(address user, uint256 c) private returns (uint256 troveId) {
        FelixBranch storage fb = felixBranch[fp_.branch];
        _approve(fb.coll, fb.bo, c);
        bytes memory call_ = abi.encodeCall(IFelixOpen.openTrove, (user, fp_.ownerIndex, c, fp_.bold, 0, 0, fp_.rate, fp_.maxFee, user, user, user));
        (bool ok, bytes memory ret) = fb.bo.call(call_);
        if (!ok) assembly { revert(add(ret, 32), mload(ret)) }
        troveId = abi.decode(ret, (uint256));
        _approve(fb.coll, fb.bo, 0);
    }

    /// @dev Sell `amountIn` of `tin` for `tout` and make sure the flash loan of `owed` `tout` can be paid back.
    function _swapCover(address tin, address tout, uint256 amountIn, uint256 owed) private {
        _approve(tin, ROUTER, amountIn);
        (bool ok, ) = ROUTER.call(route);
        if (!ok) revert SwapFailed();
        _approve(tin, ROUTER, 0);
        uint256 bal = IERC20(tout).balanceOf(address(this));
        if (bal < owed) revert Shortfall(bal, owed);
        _approve(tout, address(MORPHO), owed);
    }

    function _end(address a, address b, address c) internal {
        delete run_;
        delete route;
        _sweep(a, msg.sender);
        _sweep(b, msg.sender);
        if (c != address(0)) _sweep(c, msg.sender);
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
