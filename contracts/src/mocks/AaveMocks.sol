// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Pool-controlled token used for both aTokens and variable debt tokens in tests.
contract PoolToken is ERC20 {
    address public immutable pool;
    uint8 private immutable _dec;
    constructor(string memory n, uint8 d) ERC20(n, n) { pool = msg.sender; _dec = d; }
    function decimals() public view override returns (uint8) { return _dec; }
    function mint(address to, uint256 a) external { require(msg.sender == pool, "pool"); _mint(to, a); }
    function burn(address from, uint256 a) external { require(msg.sender == pool, "pool"); _burn(from, a); }
    /// @dev Aave credit delegation (only meaningful on debt tokens).
    mapping(address => mapping(address => uint256)) public borrowAllowance;
    function approveDelegation(address delegatee, uint256 a) external { borrowAllowance[msg.sender][delegatee] = a; }
    function useDelegation(address from, address to, uint256 a) external {
        require(msg.sender == pool, "pool");
        require(borrowAllowance[from][to] >= a, "delegation");
        borrowAllowance[from][to] -= a;
    }
}

interface IFlashReceiver { function executeOperation(address asset, uint256 amount, uint256 premium, address initiator, bytes calldata params) external returns (bool); }

/// @dev Tiny Aave v3 stand-in: one liquidation threshold per collateral, prices with 8 decimals, health factor in 1e18,
/// flashLoanSimple with a 0.05% premium. The pool is also its own addresses provider, oracle and data provider.
contract MockAavePool {
    struct R { PoolToken a; PoolToken d; uint256 price; uint256 lt; uint8 dec; bool listed; }
    mapping(address => R) public r;
    address[] public assets;

    function list(address asset, uint8 dec, uint256 price8, uint256 ltBps) external {
        R storage x = r[asset];
        if (!x.listed) { x.a = new PoolToken("aToken", dec); x.d = new PoolToken("vDebt", dec); x.listed = true; assets.push(asset); }
        x.price = price8; x.lt = ltBps; x.dec = dec;
    }
    function setPrice(address asset, uint256 price8) external { r[asset].price = price8; }
    mapping(address => uint256) public varRateRay;
    function setRate(address asset, uint256 ray) external { varRateRay[asset] = ray; }
    /// @dev Aave v3 AaveProtocolDataProvider.getReserveData shape; only the variable borrow rate is meaningful here.
    struct RD { uint256 a; uint256 b; uint256 c; uint256 d; uint256 e; uint256 liquidityRate; uint256 variableBorrowRate; uint256 h; uint256 i; uint256 j; uint256 k; uint40 l; }
    function getReserveData(address asset) external view returns (RD memory d) { d.variableBorrowRate = varRateRay[asset]; }
    function ADDRESSES_PROVIDER() external view returns (address) { return address(this); }
    function getPriceOracle() external view returns (address) { return address(this); }
    function getAssetPrice(address asset) external view returns (uint256) { return r[asset].price; }
    function getReserveTokensAddresses(address asset) external view returns (address, address, address) { return (address(r[asset].a), address(0), address(r[asset].d)); }

    function supply(address asset, uint256 amt, address onBehalf, uint16) external {
        require(IERC20(asset).transferFrom(msg.sender, address(this), amt), "in");
        r[asset].a.mint(onBehalf, amt);
    }
    function borrow(address asset, uint256 amt, uint256, uint16, address onBehalf) external {
        if (msg.sender != onBehalf) r[asset].d.useDelegation(onBehalf, msg.sender, amt);
        r[asset].d.mint(onBehalf, amt);
        require(_hf(onBehalf) >= 1e18, "hf");
        require(IERC20(asset).transfer(msg.sender, amt), "out");
    }
    function repay(address asset, uint256 amt, uint256, address onBehalf) external returns (uint256) {
        uint256 owed = r[asset].d.balanceOf(onBehalf);
        uint256 x = amt > owed ? owed : amt;
        require(IERC20(asset).transferFrom(msg.sender, address(this), x), "repay in");
        r[asset].d.burn(onBehalf, x);
        return x;
    }
    function withdraw(address asset, uint256 amt, address to) external returns (uint256) {
        r[asset].a.burn(msg.sender, amt);
        require(_hf(msg.sender) >= 1e18, "hf");
        require(IERC20(asset).transfer(to, amt), "out");
        return amt;
    }
    function flashLoanSimple(address receiver, address asset, uint256 amount, bytes calldata params, uint16) external {
        uint256 premium = (amount * 5) / 10_000;
        require(IERC20(asset).transfer(receiver, amount), "flash out");
        require(IFlashReceiver(receiver).executeOperation(asset, amount, premium, msg.sender, params), "cb");
        require(IERC20(asset).transferFrom(receiver, address(this), amount + premium), "flash in");
    }
    function getUserAccountData(address u) external view returns (uint256, uint256, uint256, uint256, uint256, uint256) {
        (uint256 c, uint256 d, uint256 w) = _sums(u);
        return (c, d, 0, c > 0 ? (w * 1e4) / c : 0, 0, _hf(u));
    }
    function _sums(address u) internal view returns (uint256 c, uint256 d, uint256 w) {
        for (uint256 i; i < assets.length; i++) {
            R storage x = r[assets[i]];
            uint256 cv = (x.a.balanceOf(u) * x.price) / 10 ** x.dec;
            c += cv; w += (cv * x.lt) / 1e4;
            d += (x.d.balanceOf(u) * x.price) / 10 ** x.dec;
        }
    }
    function _hf(address u) internal view returns (uint256) { (, uint256 d, uint256 w) = _sums(u); return d == 0 ? type(uint256).max : (w * 1e18) / d; }
}

