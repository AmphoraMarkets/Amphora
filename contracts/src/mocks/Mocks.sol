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
