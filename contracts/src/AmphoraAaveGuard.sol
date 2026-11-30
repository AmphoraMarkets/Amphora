// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "./AmphoraMorphoSwap.sol";

interface IAavePool {
    function flashLoanSimple(address receiver, address asset, uint256 amount, bytes calldata params, uint16 referralCode) external;
    function repay(address asset, uint256 amount, uint256 interestRateMode, address onBehalfOf) external returns (uint256);
    function withdraw(address asset, uint256 amount, address to) external returns (uint256);
    function getUserAccountData(address user) external view returns (uint256, uint256, uint256, uint256, uint256, uint256);
    function ADDRESSES_PROVIDER() external view returns (address);
}
interface IAddressesProvider { function getPriceOracle() external view returns (address); }
interface IAaveOracle { function getAssetPrice(address asset) external view returns (uint256); }
interface IDataProvider { function getReserveTokensAddresses(address asset) external view returns (address aToken, address stableDebt, address variableDebt); }

/// @title AmphoraAaveGuard
/// @notice Auto-protect and stop-loss / take-profit for loans on Aave-v3 forks (HyperLend, HypurrFi). A borrower stores
/// a guard for one collateral and one debt asset in one pool:
///  - protect: when the loan's health factor falls to `triggerHf`, sell just enough collateral to bring it back to
///    about `targetHf`;
///  - stop / take: when the collateral's price on the pool's own oracle reaches `stopPrice` (or `takePrice`), close the
///    loan: repay all of that debt with the collateral and return the rest in the debt asset.
/// @dev The borrower approves this contract to move their aToken (collateral). Flash loans come from the pool itself
/// (`flashLoanSimple`). Enforced here, not by the keeper: the trigger, the health band after a protect run, the sale
/// price against the pool oracle minus the borrower's slippage, only whitelisted pools, only the fixed router, keeper-
/// only runs and nothing left in the contract.
contract AmphoraAaveGuard {
    // ---- reentrancy lock (transient storage, EIP-1153) -----------------------------------------------------------
    // Every external entry point holds the lock for its whole call, so a token, router or vault called during a run can
    // never re-enter any other entry point. (Flash-loan callbacks keep their own caller and in-run checks.)
    error Reentrancy();
    modifier nonReentrant() { _enter(); _; _exit(); }
    function _enter() private { uint256 l; assembly { l := tload(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae) } if (l != 0) revert Reentrancy(); assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 1) } }
    function _exit() private { assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 0) } }

    address public immutable ROUTER;
    address public keeper;
    address public owner;
    /// @notice Whitelisted pools and their data providers (HyperLend, HypurrFi).
    mapping(address => address) public dataProvider;

    uint256 public constant HF_BAND = 0.1e18;
    uint256 public constant MAX_SLIPPAGE_BPS = 500;

    struct Guard { uint64 triggerHf; uint64 targetHf; uint128 stopPrice; uint128 takePrice; uint16 slippageBps; bool active; }
    /// @notice user => keccak(pool, collateral, debt) => guard. Health factors in 1e18; prices in the oracle's units.
    mapping(address => mapping(bytes32 => Guard)) public guards;

    enum Op { Protect, Close }
    struct Run { address user; address pool; address coll; address debt; address aToken; uint256 withdraw; uint256 minOut; Op op; }
    Run private run_;
    bytes private route;

    error NotKeeper();
    error NotOwner();
    error NotPool();
    error NotActive();
    error Busy();
    error BadGuard();
    error NoGuard();
    error PoolNotAllowed();
    error NotTriggered();
    error OutsideTarget(uint256 hf);
    error SwapFailed();
    error TooLittleOut(uint256 got, uint256 min);

    event GuardSet(address indexed user, bytes32 indexed key, address pool, address collateral, address debt);
    event GuardCancelled(address indexed user, bytes32 indexed key);
    event Protected(address indexed user, bytes32 indexed key, uint256 hfBefore, uint256 hfAfter, uint256 sold, uint256 repaid);
    event Closed(address indexed user, bytes32 indexed key, bool takeProfit, uint256 price, uint256 sold, uint256 repaid, uint256 returned);

    constructor(address router, address keeper_) {
        require(router != address(0) && keeper_ != address(0), "zero address");
        ROUTER = router;
        keeper = keeper_;
        owner = msg.sender;
    }

    function key(address pool, address coll, address debt) public pure returns (bytes32) { return keccak256(abi.encode(pool, coll, debt)); }

    // ---- borrower ---------------------------------------------------------------------------------------------
    /// @param triggerHf Health factor at which to deleverage (0 = no protect). Must be ≥ 1.02 and below targetHf − 0.1.
    /// @param stopPrice / takePrice Collateral price (pool oracle units) to close at; 0 = none; take > stop.
    function setGuard(address pool, address coll, address debt, uint64 triggerHf, uint64 targetHf, uint128 stopPrice, uint128 takePrice, uint16 slippageBps) external nonReentrant {
        if (dataProvider[pool] == address(0)) revert PoolNotAllowed();
        bool protect = triggerHf != 0;
        if (!protect && stopPrice == 0 && takePrice == 0) revert BadGuard();
        if (protect && (triggerHf < 1.02e18 || uint256(targetHf) < uint256(triggerHf) + 0.1e18 || targetHf > 5e18)) revert BadGuard();
        if (takePrice != 0 && takePrice <= stopPrice) revert BadGuard();
        if (slippageBps == 0 || slippageBps > MAX_SLIPPAGE_BPS || coll == debt) revert BadGuard();
        bytes32 k = key(pool, coll, debt);
        guards[msg.sender][k] = Guard(triggerHf, targetHf, stopPrice, takePrice, slippageBps, true);
        emit GuardSet(msg.sender, k, pool, coll, debt);
    }

    function cancel(bytes32 k) external nonReentrant {
        delete guards[msg.sender][k];
        emit GuardCancelled(msg.sender, k);
    }

    // ---- keeper -----------------------------------------------------------------------------------------------
    function healthFactor(address pool, address user) public view returns (uint256 hf) { (, , , , , hf) = IAavePool(pool).getUserAccountData(user); }
    function price(address pool, address asset) public view returns (uint256) { return IAaveOracle(IAddressesProvider(IAavePool(pool).ADDRESSES_PROVIDER()).getPriceOracle()).getAssetPrice(asset); }

    /// @notice Deleverage: flash-borrow `repayAmount` of the debt asset, repay, take `withdrawAmount` collateral, sell it.
    function protect(address user, address pool, address coll, address debt, uint256 repayAmount, uint256 withdrawAmount, bytes calldata swapData) external nonReentrant {
        bytes32 k = _begin(user, pool, coll, debt);
        Guard memory g = guards[user][k];
        if (g.triggerHf == 0) revert NoGuard();
        uint256 before = healthFactor(pool, user);
        if (before > g.triggerHf) revert NotTriggered();
        route = swapData;
        _flash(user, pool, coll, debt, repayAmount, withdrawAmount, g.slippageBps, Op.Protect);
        uint256 hf = healthFactor(pool, user);
        if (hf + HF_BAND < g.targetHf || hf > g.targetHf + HF_BAND) revert OutsideTarget(hf);
        _end(user, coll, debt);
        emit Protected(user, k, before, hf, withdrawAmount, repayAmount);
    }

    /// @notice Stop-loss / take-profit: repay all of `debt` and sell all of `coll`, return the rest in `debt`.
    function close(address user, address pool, address coll, address debt, bytes calldata swapData) external nonReentrant {
        bytes32 k = _begin(user, pool, coll, debt);
        (bool take, uint256 p, uint16 slip) = _trigger(user, pool, coll, k);
        route = swapData;
        (uint256 owed, uint256 all) = _amounts(user, pool, coll, debt);
        uint256 before = IERC20(debt).balanceOf(address(this));
        _flash(user, pool, coll, debt, owed, all, slip, Op.Close);
        uint256 left = IERC20(debt).balanceOf(address(this)) - before;
        _end(user, coll, debt);
        emit Closed(user, k, take, p, all, owed, left);
    }

    /// @dev Checks the stop/take trigger on the pool oracle and consumes the guard (one use).
    function _trigger(address user, address pool, address coll, bytes32 k) private returns (bool take, uint256 p, uint16 slip) {
        Guard memory g = guards[user][k];
        p = price(pool, coll);
        take = g.takePrice != 0 && p >= g.takePrice;
        if (!take && !(g.stopPrice != 0 && p <= g.stopPrice)) revert NotTriggered();
        slip = g.slippageBps;
        delete guards[user][k];
    }

    /// @dev The borrower's whole variable debt in `debt` and whole collateral balance in `coll`.
    function _amounts(address user, address pool, address coll, address debt) private view returns (uint256 owed, uint256 all) {
        (, , address vDebt) = IDataProvider(dataProvider[pool]).getReserveTokensAddresses(debt);
        (address aColl, , ) = IDataProvider(dataProvider[pool]).getReserveTokensAddresses(coll);
        owed = IERC20(vDebt).balanceOf(user);
        all = IERC20(aColl).balanceOf(user);
    }

    /// @notice Pool flash-loan callback.
    function executeOperation(address asset, uint256 amount, uint256 premium, address initiator, bytes calldata) external returns (bool) {
        Run memory r = run_;
        if (r.user == address(0)) revert NotActive();
        if (msg.sender != r.pool || initiator != address(this) || asset != r.debt) revert NotPool();
        _approve(r.debt, r.pool, amount);
        IAavePool(r.pool).repay(r.debt, amount, 2, r.user);
        // Take the collateral: the borrower approved this contract on the aToken.
        _pull(r.aToken, r.user, r.withdraw);
        uint256 got0 = IAavePool(r.pool).withdraw(r.coll, r.withdraw, address(this));
        uint256 before = IERC20(r.debt).balanceOf(address(this));
        _approve(r.coll, ROUTER, got0);
        (bool ok, ) = ROUTER.call(route);
        if (!ok) revert SwapFailed();
        _approve(r.coll, ROUTER, 0);
        uint256 got = IERC20(r.debt).balanceOf(address(this)) - before;
        uint256 owe = amount + premium;
        if (got < r.minOut || got < owe) revert TooLittleOut(got, r.minOut > owe ? r.minOut : owe);
        // Protect: anything beyond what the flash loan needs repays more of the borrower's debt.
        if (r.op == Op.Protect && got > owe) {
            _approve(r.debt, r.pool, got - owe);
            try IAavePool(r.pool).repay(r.debt, got - owe, 2, r.user) {} catch {}
        }
        _approve(r.debt, r.pool, owe);
        return true;
    }

    // ---- admin ------------------------------------------------------------------------------------------------
    function allowPool(address pool, address provider) external nonReentrant { if (msg.sender != owner) revert NotOwner(); dataProvider[pool] = provider; }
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

    // ---- internals --------------------------------------------------------------------------------------------
    function _begin(address user, address pool, address coll, address debt) private returns (bytes32 k) {
        if (msg.sender != keeper) revert NotKeeper();
        if (run_.user != address(0)) revert Busy();
        if (dataProvider[pool] == address(0)) revert PoolNotAllowed();
        k = key(pool, coll, debt);
        if (!guards[user][k].active) revert NoGuard();
        run_.user = user; // lock before any external call
    }

    function _flash(address user, address pool, address coll, address debt, uint256 amount, uint256 withdrawAmount, uint16 slip, Op op) private {
        (address aColl, , ) = IDataProvider(dataProvider[pool]).getReserveTokensAddresses(coll);
        uint256 value = (withdrawAmount * price(pool, coll) * 10 ** _dec(debt)) / (price(pool, debt) * 10 ** _dec(coll));
        run_ = Run(user, pool, coll, debt, aColl, withdrawAmount, (value * (10_000 - slip)) / 10_000, op);
        IAavePool(pool).flashLoanSimple(address(this), debt, amount, "", 0);
    }

    function _end(address user, address coll, address debt) private {
        delete run_;
        delete route;
        _sweep(debt, user);
        _sweep(coll, user);
    }

    function _dec(address token) private view returns (uint256) {
        (bool ok, bytes memory r) = token.staticcall(abi.encodeWithSignature("decimals()"));
        return ok && r.length >= 32 ? abi.decode(r, (uint8)) : 18;
    }

    function _pull(address token, address from, uint256 amount) private {
        (bool ok, bytes memory r) = token.call(abi.encodeCall(IERC20.transferFrom, (from, address(this), amount)));
        require(ok && (r.length == 0 || abi.decode(r, (bool))), "pull");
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
