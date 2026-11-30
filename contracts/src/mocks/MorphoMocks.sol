// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {MarketParams} from "../AmphoraMorphoSwap.sol";

interface IERC20M {
    function transfer(address, uint256) external returns (bool);
    function transferFrom(address, address, uint256) external returns (bool);
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
}

library SafeT {
    function t(address token, address to, uint256 a) internal { _c(token, abi.encodeCall(IERC20M.transfer, (to, a))); }
    function tf(address token, address f, address to, uint256 a) internal { _c(token, abi.encodeCall(IERC20M.transferFrom, (f, to, a))); }
    function _c(address token, bytes memory d) private {
        (bool ok, bytes memory r) = token.call(d);
        require(ok && (r.length == 0 || abi.decode(r, (bool))), "token call");
    }
}

interface IFlashCallback { function onMorphoFlashLoan(uint256 assets, bytes calldata data) external; }
interface ILiqCallback { function onMorphoLiquidate(uint256 repaidAssets, bytes calldata data) external; }

/// @dev Tiny Morpho Blue stand-in for unit tests: share accounting with virtual shares, authorization,
/// a fixed price per market (collateral -> loan, 1e36 scale like Morpho oracles) and an LLTV health check.
contract MockMorpho {
    struct Pos { uint128 borrowShares; uint128 collateral; }
    struct Mkt { uint128 tba; uint128 tbs; }
    mapping(bytes32 => mapping(address => Pos)) public pos;
    mapping(bytes32 => Mkt) public mkt;
    mapping(bytes32 => uint256) public price;
    mapping(address => mapping(address => bool)) public isAuthorized;
    uint256 public interestBps; // added to tba on every accrueInterest call, to make debt drift

    function id(MarketParams memory m) public pure returns (bytes32) { return keccak256(abi.encode(m)); }
    function setPrice(MarketParams memory m, uint256 p) external { price[id(m)] = p; }
    function setInterestBps(uint256 b) external { interestBps = b; }
    function setAuthorization(address who, bool v) external { isAuthorized[msg.sender][who] = v; }

    function position(bytes32 i, address u) external view returns (uint256, uint128, uint128) {
        Pos memory p = pos[i][u]; return (0, p.borrowShares, p.collateral);
    }
    function market(bytes32 i) external view returns (uint128, uint128, uint128, uint128, uint128, uint128) {
        Mkt memory k = mkt[i]; return (0, 0, k.tba, k.tbs, 0, 0);
    }
    function accrueInterest(MarketParams memory m) external {
        Mkt storage k = mkt[id(m)];
        k.tba += uint128((uint256(k.tba) * interestBps) / 10_000);
    }

    function _auth(address onBehalf) private view {
        require(msg.sender == onBehalf || isAuthorized[onBehalf][msg.sender], "unauthorized");
    }
    function _debt(bytes32 i, address u) internal view returns (uint256) {
        Mkt memory k = mkt[i];
        return (uint256(pos[i][u].borrowShares) * (uint256(k.tba) + 1) + (uint256(k.tbs) + 1e6) - 1) / (uint256(k.tbs) + 1e6);
    }
    function _healthy(MarketParams memory m, address u) internal view returns (bool) {
        bytes32 i = id(m);
        uint256 maxBorrow = (uint256(pos[i][u].collateral) * price[i] / 1e36) * m.lltv / 1e18;
        return _debt(i, u) <= maxBorrow;
    }

    function supplyCollateral(MarketParams memory m, uint256 assets, address onBehalf, bytes calldata) external {
        SafeT.tf(m.collateralToken, msg.sender, address(this), assets);
        pos[id(m)][onBehalf].collateral += uint128(assets);
    }
    function withdrawCollateral(MarketParams memory m, uint256 assets, address onBehalf, address receiver) external {
        _auth(onBehalf);
        pos[id(m)][onBehalf].collateral -= uint128(assets);
        require(_healthy(m, onBehalf), "insufficient collateral");
        SafeT.t(m.collateralToken, receiver, assets);
    }
    function borrow(MarketParams memory m, uint256 assets, uint256, address onBehalf, address receiver) external returns (uint256, uint256) {
        _auth(onBehalf);
        bytes32 i = id(m);
        Mkt storage k = mkt[i];
        uint256 shares = (assets * (uint256(k.tbs) + 1e6) + (uint256(k.tba) + 1) - 1) / (uint256(k.tba) + 1);
        k.tba += uint128(assets); k.tbs += uint128(shares);
        pos[i][onBehalf].borrowShares += uint128(shares);
        require(_healthy(m, onBehalf), "insufficient collateral");
        SafeT.t(m.loanToken, receiver, assets);
        return (assets, shares);
    }
    function repay(MarketParams memory m, uint256, uint256 shares, address onBehalf, bytes calldata) external returns (uint256, uint256) {
        bytes32 i = id(m);
        Mkt storage k = mkt[i];
        uint256 assets = (shares * (uint256(k.tba) + 1) + (uint256(k.tbs) + 1e6) - 1) / (uint256(k.tbs) + 1e6);
        pos[i][onBehalf].borrowShares -= uint128(shares);
        k.tbs -= uint128(shares);
        k.tba = assets > k.tba ? 0 : k.tba - uint128(assets);
        SafeT.tf(m.loanToken, msg.sender, address(this), assets);
        return (assets, shares);
    }
    /// @dev Morpho's liquidation: only when unhealthy; LIF = min(1.15, 1 / (1 - 0.3 (1 - lltv))); collateral first,
    /// then the `onMorphoLiquidate` callback, then the repayment is pulled.
    function liquidate(MarketParams memory m, address borrower, uint256 seized, uint256, bytes calldata data) external returns (uint256, uint256) {
        bytes32 i = id(m);
        require(!_healthy(m, borrower), "position is healthy");
        uint256 lif = 1e36 / (1e18 - (3e17 * (1e18 - m.lltv)) / 1e18);
        if (lif > 1.15e18) lif = 1.15e18;
        uint256 repaid = ((seized * price[i] + 1e36 - 1) / 1e36 * 1e18 + lif - 1) / lif;
        Mkt storage k = mkt[i];
        uint256 shares = (repaid * (uint256(k.tbs) + 1e6)) / (uint256(k.tba) + 1);
        pos[i][borrower].borrowShares -= uint128(shares);
        pos[i][borrower].collateral -= uint128(seized);
        k.tbs -= uint128(shares); k.tba -= uint128(repaid);
        SafeT.t(m.collateralToken, msg.sender, seized);
        ILiqCallback(msg.sender).onMorphoLiquidate(repaid, data);
        SafeT.tf(m.loanToken, msg.sender, address(this), repaid);
        return (seized, repaid);
    }
    function flashLoan(address token, uint256 assets, bytes calldata data) external {
        SafeT.t(token, msg.sender, assets);
        IFlashCallback(msg.sender).onMorphoFlashLoan(assets, data);
        SafeT.tf(token, msg.sender, address(this), assets);
    }
}

/// @dev Router stand-in. `swap` pulls `amountIn` of tokenIn from the caller and pays `amountOut` of tokenOut from its own
/// balance. Modes let tests play a hostile router (or a keeper feeding hostile swap data): re-enter the helper, try to
/// pull more than it was approved for, or pay the output to someone else (`Divert`, to `target`).
contract MockRouter {
    enum Mode { Honest, Reenter, OverPull, Revert, Divert }
    Mode public mode;
    address public target;
    bytes public reenterData;
    bool public reentered;
    bool public reenterSucceeded;

    function setMode(Mode m, address t, bytes calldata d) external { mode = m; target = t; reenterData = d; }

    function swap(address tokenIn, address tokenOut, uint256 amountIn, uint256 amountOut) external {
        if (mode == Mode.Revert) revert("router down");
        if (mode == Mode.Reenter) {
            (bool ok, ) = target.call(reenterData);
            reentered = true;
            reenterSucceeded = ok;
        }
        uint256 pull = mode == Mode.OverPull ? amountIn + 1 : amountIn;
        SafeT.tf(tokenIn, msg.sender, address(this), pull);
        SafeT.t(tokenOut, mode == Mode.Divert ? target : msg.sender, amountOut);
    }
}

/// @dev USDT-style token: approve reverts when changing a non-zero allowance to another non-zero value, and
/// transfer/approve return nothing.
contract MockUSDT {
    string public name = "Tether"; string public symbol = "USDT"; uint8 public decimals = 6;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    function mint(address to, uint256 a) external { balanceOf[to] += a; }
    function approve(address s, uint256 a) external {
        require(a == 0 || allowance[msg.sender][s] == 0, "usdt approve");
        allowance[msg.sender][s] = a;
    }
    function transfer(address to, uint256 a) external { balanceOf[msg.sender] -= a; balanceOf[to] += a; }
    function transferFrom(address f, address to, uint256 a) external {
        uint256 al = allowance[f][msg.sender];
        require(al >= a, "allowance");
        if (al != type(uint256).max) allowance[f][msg.sender] = al - a;
        balanceOf[f] -= a; balanceOf[to] += a;
    }
}

/// @dev PreLiquidation stand-in: sends `seized` collateral to the caller, calls back, then pulls `repay` loan tokens.
contract MockPreLiquidation {
    address public collateral; address public loan; uint256 public seized; uint256 public repay;
    constructor(address c, address l, uint256 s, uint256 r) { collateral = c; loan = l; seized = s; repay = r; }
    function preLiquidate(address, uint256, uint256, bytes calldata data) external returns (uint256, uint256) {
        SafeT.t(collateral, msg.sender, seized);
        (bool ok, bytes memory ret) = msg.sender.call(abi.encodeWithSignature("onPreLiquidate(uint256,bytes)", repay, data));
        if (!ok) assembly { revert(add(ret, 32), mload(ret)) }
        SafeT.tf(loan, msg.sender, address(this), repay);
        return (seized, repay);
    }
}

/// @dev Morpho-style oracle stand-in: price of one collateral unit in loan units, scaled by 1e36.
contract MockOracle {
    uint256 public price;
    function set(uint256 p) external { price = p; }
}

struct MarketM { uint128 totalSupplyAssets; uint128 totalSupplyShares; uint128 totalBorrowAssets; uint128 totalBorrowShares; uint128 lastUpdate; uint128 fee; }

/// @dev IRM stand-in: a base per-second rate per market plus `slope` per loan unit borrowed (so more debt costs more).
contract MockIrm {
    mapping(bytes32 => uint256) public base;
    uint256 public slope;
    function set(MarketParams memory m, uint256 perSecond) external { base[keccak256(abi.encode(m))] = perSecond; }
    function setSlope(uint256 s) external { slope = s; }
    function borrowRateView(MarketParams memory m, MarketM memory k) external view returns (uint256) {
        return base[keccak256(abi.encode(m))] + uint256(k.totalBorrowAssets) * slope;
    }
}

