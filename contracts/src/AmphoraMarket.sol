// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// @notice Price of one whole collateral token in raw loan-token units, scaled by 1e18, plus its update time.
/// e.g. HYPE at $63 with 6-decimal USDC as loan token: 63e6 * 1e18.
interface IPriceFeed {
    function latestPrice() external view returns (uint256 price, uint256 updatedAt);
}

/**
 * @title AmphoraMarket
 * @notice Isolated lending market: one loan token, one collateral token.
 *         Loan-to-value comes from Amphora's depth-aware risk engine and can only be RAISED through a
 *         timelock, while the risk keeper may LOWER it at once when order-book depth thins.
 * @dev    GUARDED LAUNCH. Not deployed. Must pass an independent security review before any deployment.
 */
contract AmphoraMarket is ReentrancyGuard {
    using SafeERC20 for IERC20;
    using Math for uint256;

    uint256 internal constant WAD = 1e18;
    uint256 internal constant BPS = 10_000;
    uint256 public constant MAX_LTV_BPS = 7_000;
    uint256 public constant LIQ_BONUS_BPS = 500; // 5% to liquidators
    uint256 public constant CLOSE_FACTOR_BPS = 5_000; // max 50% of debt per liquidation
    uint256 public constant TIMELOCK = 1 days;
    uint256 public constant MAX_PRICE_AGE = 1 hours;

    IERC20 public immutable loanToken;
    IERC20 public immutable collateralToken;
    uint256 internal immutable collateralScale; // 10 ** collateral decimals

    IPriceFeed public immutable priceFeed; // cannot be swapped after deployment
    address public owner;
    address public pendingOwner; // two-step ownership transfer
    address public guardian; // may pause
    address public riskKeeper; // may lower LTV instantly

    uint256 public ltvBps;
    uint256 public liqThresholdBps;
    uint256 public supplyCap;
    bool public paused;

    struct PendingRisk { uint256 ltvBps; uint256 liqBps; uint256 eta; }
    PendingRisk public pendingRisk;

    // Interest rate model (per year, WAD): kinked at `optimalUtil`.
    uint256 public constant OPTIMAL_UTIL = 0.8e18;
    uint256 public constant RATE_AT_OPTIMAL = 0.08e18;
    uint256 public constant RATE_AT_FULL = 1e18;
    uint256 public constant RESERVE_FACTOR = 0.1e18;

    uint256 public totalSupplyAssets;
    uint256 public totalSupplyShares;
    uint256 public totalBorrowAssets;
    uint256 public totalBorrowShares;
    uint256 public reserves;
    uint256 public lastAccrual;

    mapping(address => uint256) public supplyShares;
    mapping(address => uint256) public borrowShares;
    mapping(address => uint256) public collateral;

    event Supply(address indexed user, uint256 assets, uint256 shares);
    event Withdraw(address indexed user, uint256 assets, uint256 shares);
    event SupplyCollateral(address indexed user, uint256 amount);
    event WithdrawCollateral(address indexed user, uint256 amount);
    event Borrow(address indexed user, uint256 assets, uint256 shares);
    event Repay(address indexed payer, address indexed user, uint256 assets, uint256 shares);
    event Liquidate(address indexed liquidator, address indexed user, uint256 repaid, uint256 seized, uint256 badDebt);
    event RiskQueued(uint256 ltvBps, uint256 liqBps, uint256 eta);
    event RiskUpdated(uint256 ltvBps, uint256 liqBps);
    event Paused(bool paused);
    event SupplyCapSet(uint256 cap);
    event RolesSet(address indexed owner, address guardian, address riskKeeper);
    event OwnershipProposed(address indexed pendingOwner);
    event ReservesWithdrawn(address indexed to, uint256 amount);

    error NotAuthorized();
    error IsPaused();
    error ZeroAmount();
    error CapExceeded();
    error Unhealthy();
    error Healthy();
    error BadParams();
    error TooEarly();
    error StalePrice();
    error InsufficientLiquidity();

    modifier only(address who) { if (msg.sender != who) revert NotAuthorized(); _; }
    modifier whenNotPaused() { if (paused) revert IsPaused(); _; }

    constructor(
        IERC20 _loan,
        IERC20 _collateral,
        IPriceFeed _feed,
        uint256 _ltvBps,
        uint256 _liqBps,
        uint256 _supplyCap,
        address _owner,
        address _guardian,
        address _keeper
    ) {
        if (_ltvBps == 0 || _ltvBps > MAX_LTV_BPS || _liqBps <= _ltvBps || _liqBps >= BPS) revert BadParams();
        if (address(_loan) == address(0) || address(_collateral) == address(0) || address(_feed) == address(0) || _owner == address(0)) revert BadParams();
        loanToken = _loan;
        collateralToken = _collateral;
        collateralScale = 10 ** IERC20Metadata(address(_collateral)).decimals();
        priceFeed = _feed;
        ltvBps = _ltvBps;
        liqThresholdBps = _liqBps;
        supplyCap = _supplyCap;
        owner = _owner;
        guardian = _guardian;
        riskKeeper = _keeper;
        lastAccrual = block.timestamp;
    }

    // ---------------------------------------------------------------- interest

    function utilization() public view returns (uint256) {
        return totalSupplyAssets == 0 ? 0 : totalBorrowAssets.mulDiv(WAD, totalSupplyAssets);
    }

    function borrowRate() public view returns (uint256) {
        uint256 u = utilization();
        if (u <= OPTIMAL_UTIL) return RATE_AT_OPTIMAL.mulDiv(u, OPTIMAL_UTIL);
        return RATE_AT_OPTIMAL + (RATE_AT_FULL - RATE_AT_OPTIMAL).mulDiv(u - OPTIMAL_UTIL, WAD - OPTIMAL_UTIL);
    }

    function accrue() public {
        uint256 dt = block.timestamp - lastAccrual;
        if (dt == 0) return;
        lastAccrual = block.timestamp;
        if (totalBorrowAssets == 0) return;
        uint256 interest = totalBorrowAssets.mulDiv(borrowRate() * dt, WAD * 365 days);
        uint256 toReserve = interest.mulDiv(RESERVE_FACTOR, WAD);
        totalBorrowAssets += interest;
        totalSupplyAssets += interest - toReserve;
        reserves += toReserve;
    }

    // ---------------------------------------------------------------- lenders

    function supply(uint256 assets) external nonReentrant whenNotPaused returns (uint256 shares) {
        if (assets == 0) revert ZeroAmount();
        accrue();
        if (totalSupplyAssets + assets > supplyCap) revert CapExceeded();
        shares = _toShares(assets, totalSupplyAssets, totalSupplyShares, Math.Rounding.Floor);
        supplyShares[msg.sender] += shares;
        totalSupplyShares += shares;
        totalSupplyAssets += assets;
        loanToken.safeTransferFrom(msg.sender, address(this), assets);
        emit Supply(msg.sender, assets, shares);
    }

    /// @notice Withdrawals stay open while paused so lenders can always exit if liquidity allows.
    function withdraw(uint256 assets) external nonReentrant returns (uint256 shares) {
        if (assets == 0) revert ZeroAmount();
        accrue();
        shares = _toShares(assets, totalSupplyAssets, totalSupplyShares, Math.Rounding.Ceil);
        supplyShares[msg.sender] -= shares;
        totalSupplyShares -= shares;
        totalSupplyAssets -= assets;
        if (totalBorrowAssets > totalSupplyAssets) revert InsufficientLiquidity();
        loanToken.safeTransfer(msg.sender, assets);
        emit Withdraw(msg.sender, assets, shares);
    }

    // ---------------------------------------------------------------- borrowers

    function supplyCollateral(uint256 amount) external nonReentrant whenNotPaused {
        if (amount == 0) revert ZeroAmount();
        collateral[msg.sender] += amount;
        collateralToken.safeTransferFrom(msg.sender, address(this), amount);
        emit SupplyCollateral(msg.sender, amount);
    }

    function withdrawCollateral(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        accrue();
        collateral[msg.sender] -= amount;
        if (!_withinLtv(msg.sender)) revert Unhealthy();
        collateralToken.safeTransfer(msg.sender, amount);
        emit WithdrawCollateral(msg.sender, amount);
    }

    function borrow(uint256 assets) external nonReentrant whenNotPaused returns (uint256 shares) {
        if (assets == 0) revert ZeroAmount();
        accrue();
        shares = _toShares(assets, totalBorrowAssets, totalBorrowShares, Math.Rounding.Ceil);
        borrowShares[msg.sender] += shares;
        totalBorrowShares += shares;
        totalBorrowAssets += assets;
        if (totalBorrowAssets > totalSupplyAssets) revert InsufficientLiquidity();
        if (!_withinLtv(msg.sender)) revert Unhealthy();
        loanToken.safeTransfer(msg.sender, assets);
        emit Borrow(msg.sender, assets, shares);
    }

    /// @notice Repay is never paused. `assets` is capped at the user's debt.
    function repay(address user, uint256 assets) external nonReentrant returns (uint256 repaid) {
        accrue();
        uint256 debt = debtOf(user);
        repaid = assets > debt ? debt : assets;
        if (repaid == 0) revert ZeroAmount();
        uint256 shares = repaid == debt ? borrowShares[user] : _toShares(repaid, totalBorrowAssets, totalBorrowShares, Math.Rounding.Floor);
        borrowShares[user] -= shares;
        totalBorrowShares -= shares;
        totalBorrowAssets -= repaid;
        loanToken.safeTransferFrom(msg.sender, address(this), repaid);
        emit Repay(msg.sender, user, repaid, shares);
    }

    // ---------------------------------------------------------------- liquidation

    function liquidate(address user, uint256 repayAssets) external nonReentrant returns (uint256 seized) {
        accrue();
        if (_withinThreshold(user)) revert Healthy();
        uint256 debt = debtOf(user);
        uint256 maxRepay = debt.mulDiv(CLOSE_FACTOR_BPS, BPS, Math.Rounding.Ceil);
        uint256 repaid = repayAssets > maxRepay ? maxRepay : repayAssets;
        if (repaid == 0) revert ZeroAmount();

        (uint256 price,) = _price();
        // collateral seized = repaid * (1 + bonus) / price
        seized = repaid.mulDiv((BPS + LIQ_BONUS_BPS) * collateralScale * WAD, BPS * price);
        uint256 badDebt = 0;
        if (seized >= collateral[user]) {
            seized = collateral[user];
            repaid = seized.mulDiv(price * BPS, collateralScale * WAD * (BPS + LIQ_BONUS_BPS));
            // whatever debt remains with no collateral behind it is socialized across lenders
            badDebt = debt - repaid;
        }
        collateral[user] -= seized;

        uint256 sharesRepaid = repaid + badDebt == debt ? borrowShares[user] : _toShares(repaid, totalBorrowAssets, totalBorrowShares, Math.Rounding.Floor);
        borrowShares[user] -= sharesRepaid;
        totalBorrowShares -= sharesRepaid;
        totalBorrowAssets -= repaid + badDebt;
        if (badDebt > 0) totalSupplyAssets -= badDebt > totalSupplyAssets ? totalSupplyAssets : badDebt;

        loanToken.safeTransferFrom(msg.sender, address(this), repaid);
        collateralToken.safeTransfer(msg.sender, seized);
        emit Liquidate(msg.sender, user, repaid, seized, badDebt);
    }

    // ---------------------------------------------------------------- views

    function debtOf(address user) public view returns (uint256) {
        return _toAssets(borrowShares[user], totalBorrowAssets, totalBorrowShares, Math.Rounding.Ceil);
    }

    function supplyBalanceOf(address user) external view returns (uint256) {
        return _toAssets(supplyShares[user], totalSupplyAssets, totalSupplyShares, Math.Rounding.Floor);
    }

    function collateralValue(address user) public view returns (uint256) {
        (uint256 price,) = _price();
        return collateral[user].mulDiv(price, collateralScale * WAD);
    }

    function isHealthy(address user) external view returns (bool) { return _withinThreshold(user); }

    // ---------------------------------------------------------------- admin

    /// @notice Risk keeper can only make the market safer, instantly.
    function lowerRisk(uint256 newLtvBps, uint256 newLiqBps) external only(riskKeeper) {
        if (newLtvBps == 0 || newLtvBps > ltvBps || newLiqBps > liqThresholdBps || newLiqBps <= newLtvBps) revert BadParams();
        ltvBps = newLtvBps;
        liqThresholdBps = newLiqBps;
        delete pendingRisk;
        emit RiskUpdated(newLtvBps, newLiqBps);
    }

    /// @notice Raising limits goes through a timelock so users can react.
    function queueRisk(uint256 newLtvBps, uint256 newLiqBps) external only(owner) {
        if (newLtvBps == 0 || newLtvBps > MAX_LTV_BPS || newLiqBps <= newLtvBps || newLiqBps >= BPS) revert BadParams();
        pendingRisk = PendingRisk(newLtvBps, newLiqBps, block.timestamp + TIMELOCK);
        emit RiskQueued(newLtvBps, newLiqBps, block.timestamp + TIMELOCK);
    }

    function executeRisk() external only(owner) {
        PendingRisk memory p = pendingRisk;
        if (p.eta == 0 || block.timestamp < p.eta) revert TooEarly();
        ltvBps = p.ltvBps;
        liqThresholdBps = p.liqBps;
        delete pendingRisk;
        emit RiskUpdated(p.ltvBps, p.liqBps);
    }

    function setPaused(bool p) external {
        if (msg.sender != guardian && msg.sender != owner) revert NotAuthorized();
        paused = p;
        emit Paused(p);
    }

    function setSupplyCap(uint256 cap) external only(owner) { supplyCap = cap; emit SupplyCapSet(cap); }

    /// @notice Guardian and keeper change at once; ownership moves in two steps so a typo cannot lose the market.
    function setRoles(address _guardian, address _keeper) external only(owner) {
        guardian = _guardian; riskKeeper = _keeper;
        emit RolesSet(owner, _guardian, _keeper);
    }

    function proposeOwner(address _pending) external only(owner) {
        pendingOwner = _pending;
        emit OwnershipProposed(_pending);
    }

    function acceptOwnership() external only(pendingOwner) {
        owner = pendingOwner;
        pendingOwner = address(0);
        emit RolesSet(owner, guardian, riskKeeper);
    }

    function withdrawReserves(address to, uint256 amount) external only(owner) nonReentrant {
        accrue();
        reserves -= amount;
        if (totalBorrowAssets > totalSupplyAssets) revert InsufficientLiquidity();
        loanToken.safeTransfer(to, amount);
        emit ReservesWithdrawn(to, amount);
    }

    // ---------------------------------------------------------------- internals

    function _price() internal view returns (uint256 price, uint256 updatedAt) {
        (price, updatedAt) = priceFeed.latestPrice();
        // A timestamp from the future is as untrustworthy as an old one.
        if (price == 0 || updatedAt > block.timestamp || block.timestamp - updatedAt > MAX_PRICE_AGE) revert StalePrice();
    }

    function _withinLtv(address user) internal view returns (bool) {
        uint256 debt = debtOf(user);
        if (debt == 0) return true;
        return debt <= collateralValue(user).mulDiv(ltvBps, BPS);
    }

    function _withinThreshold(address user) internal view returns (bool) {
        uint256 debt = debtOf(user);
        if (debt == 0) return true;
        return debt <= collateralValue(user).mulDiv(liqThresholdBps, BPS);
    }

    // Virtual shares/assets guard against first-depositor inflation attacks.
    function _toShares(uint256 assets, uint256 totalAssets, uint256 totalShares, Math.Rounding r) internal pure returns (uint256) {
        return assets.mulDiv(totalShares + 1e6, totalAssets + 1, r);
    }

    function _toAssets(uint256 shares, uint256 totalAssets, uint256 totalShares, Math.Rounding r) internal pure returns (uint256) {
        return shares.mulDiv(totalAssets + 1, totalShares + 1e6, r);
    }
}
