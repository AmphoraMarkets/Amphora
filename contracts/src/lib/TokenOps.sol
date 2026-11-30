// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface ITokenOps {
    function approve(address spender, uint256 amount) external returns (bool);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// @title TokenOps
/// @notice The one copy of Amphora's token calls, shared by every contract. Works with tokens that return nothing
/// (USDT style), and with tokens that refuse to change a non-zero allowance (approve falls back to 0 first).
library TokenOps {
    function _ok(bool ok, bytes memory r) private pure returns (bool) { return ok && (r.length == 0 || abi.decode(r, (bool))); }

    /// @dev Approve `amount`; if the token refuses (non-zero → non-zero), reset to 0 and approve again.
    function approve(address token, address spender, uint256 amount) internal {
        (bool ok, bytes memory r) = token.call(abi.encodeCall(ITokenOps.approve, (spender, amount)));
        if (!_ok(ok, r)) {
            (ok, r) = token.call(abi.encodeCall(ITokenOps.approve, (spender, 0)));
            require(_ok(ok, r), "approve 0");
            (ok, r) = token.call(abi.encodeCall(ITokenOps.approve, (spender, amount)));
            require(_ok(ok, r), "approve");
        }
    }

    function pull(address token, address from, uint256 amount) internal {
        (bool ok, bytes memory r) = token.call(abi.encodeCall(ITokenOps.transferFrom, (from, address(this), amount)));
        require(_ok(ok, r), "pull");
    }

    /// @dev Send this contract's whole balance of `token` to `to` (no-op when there is none).
    function sweep(address token, address to, string memory what) internal {
        uint256 b = ITokenOps(token).balanceOf(address(this));
        if (b == 0) return;
        (bool ok, bytes memory r) = token.call(abi.encodeCall(ITokenOps.transfer, (to, b)));
        require(_ok(ok, r), what);
    }
}
