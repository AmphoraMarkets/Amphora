// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract MockToken is ERC20 {
    uint8 private immutable _dec;
    constructor(string memory n, string memory s, uint8 d) ERC20(n, s) { _dec = d; }
    function decimals() public view override returns (uint8) { return _dec; }
    function mint(address to, uint256 amt) external { _mint(to, amt); }
}

contract MockFeed {
    uint256 public price;
    uint256 public updatedAt;
    function set(uint256 p) external { price = p; updatedAt = block.timestamp; }
    function setAt(uint256 p, uint256 at) external { price = p; updatedAt = at; }
    function latestPrice() external view returns (uint256, uint256) { return (price, updatedAt); }
}

/// Stand-in for a HyperCore price precompile: returns the uint64 stored for the requested index.
contract MockPrecompile {
    mapping(uint32 => uint64) public px;
    function set(uint32 i, uint64 p) external { px[i] = p; }
    fallback(bytes calldata data) external returns (bytes memory) {
        uint32 i = abi.decode(data, (uint32));
        return abi.encode(px[i]);
    }
}

contract MockRate {
    uint256 public rate = 1e18;
    function setRate(uint256 r) external { rate = r; }
    function kHYPEToHYPE(uint256 amount) external view returns (uint256) { return amount * rate / 1e18; }
}

import {ERC4626} from "@openzeppelin/contracts/token/ERC20/extensions/ERC4626.sol";
import {IERC20 as OZIERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @dev Plain ERC-4626 vault whose share price tests can raise by sending it assets ("yield").
contract MockVault is ERC4626 {
    constructor(OZIERC20 a, string memory n) ERC20(n, n) ERC4626(a) {}
}

/// @dev Wrapped native token (WHYPE stand-in): deposit/withdraw native 1:1.
contract MockWrapped is ERC20 {
    constructor() ERC20("Wrapped HYPE", "WHYPE") {}
    function deposit() external payable { _mint(msg.sender, msg.value); }
    function withdraw(uint256 a) external { _burn(msg.sender, a); (bool ok, ) = msg.sender.call{ value: a }(""); require(ok, "send"); }
    receive() external payable { _mint(msg.sender, msg.value); }
}

/// @dev A wallet that refuses native transfers (to test the WHYPE fallback).
contract NoNative {
    receive() external payable { revert("no"); }
    function exec(address t, bytes calldata d) external { (bool ok, bytes memory r) = t.call(d); if (!ok) assembly { revert(add(r, 32), mload(r)) } }
}
