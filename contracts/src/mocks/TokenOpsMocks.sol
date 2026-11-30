// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import { TokenOps } from "../lib/TokenOps.sol";

/// @dev Exposes TokenOps for tests.
contract TokenOpsHarness {
    function approve(address t, address s, uint256 a) external { TokenOps.approve(t, s, a); }
    function pull(address t, address f, uint256 a) external { TokenOps.pull(t, f, a); }
    function sweep(address t, address to) external { TokenOps.sweep(t, to, "sweep"); }
}

/// @dev A token whose every call can be told to behave badly.
contract OddToken {
    enum Mode { Normal, ReturnFalse, Revert, NoReturn, StrictApprove, ZeroOnly }
    Mode public mode;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    uint256 public approvals;
    function setMode(Mode m) external { mode = m; }
    function mint(address to, uint256 a) external { balanceOf[to] += a; }
    function _end(bool v) private view {
        if (mode == Mode.Revert) revert("odd");
        if (mode == Mode.NoReturn) assembly { return(0, 0) }
        if (mode == Mode.ReturnFalse) { assembly { mstore(0, 0) return(0, 32) } }
        assembly { mstore(0, v) return(0, 32) }
    }
    function approve(address s, uint256 a) external {
        approvals++;
        if (mode == Mode.StrictApprove && a != 0 && allowance[msg.sender][s] != 0) { assembly { mstore(0, 0) return(0, 32) } }
        if (mode == Mode.ZeroOnly && a != 0) { assembly { mstore(0, 0) return(0, 32) } }
        allowance[msg.sender][s] = a;
        if (mode == Mode.StrictApprove || mode == Mode.ZeroOnly) { assembly { mstore(0, 1) return(0, 32) } }
        _end(true);
    }
    function transfer(address to, uint256 a) external { balanceOf[msg.sender] -= a; balanceOf[to] += a; _end(true); }
    function transferFrom(address f, address to, uint256 a) external { balanceOf[f] -= a; balanceOf[to] += a; _end(true); }
}
