// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/**
 * @title AmphoraMorphoOracle
 * @notice Morpho Blue oracle (IOracle) priced from HyperCore's perp oracle price, read through the HyperEVM
 *         precompile. HyperCore's oracle price is the validators' stake-weighted median of spot prices on major
 *         exchanges, refreshed every few seconds, so it cannot be moved by trading on HyperEVM pools.
 * @dev    Returns the price of 1 wei of collateral in loan-token wei, scaled by 1e36, as Morpho Blue expects,
 *         assuming the loan token is a USD stablecoin at $1 (the usual assumption for USDC markets).
 *         No owner and nothing to update: every parameter is immutable, like the Morpho market that uses it.
 *         Reverts on a zero or unreadable price, which pauses borrows and liquidations in the market until the
 *         precompile answers again (Morpho has no other way to signal a missing price).
 */
contract AmphoraMorphoOracle {
    address internal constant ORACLE_PX = 0x0000000000000000000000000000000000000807;

    /// @notice HyperCore perp index of the collateral's coin (e.g. 5 for SOL).
    uint32 public immutable perpIndex;
    /// @notice Multiplier from a raw precompile price to Morpho's 1e36-scaled loan-wei-per-collateral-wei price.
    uint256 public immutable scale;

    error BadParams();
    error PrecompileFailed();
    error ZeroPrice();

    /// @param _perpIndex     HyperCore perp index of the collateral's coin.
    /// @param _szDecimals    that perp's szDecimals; HyperCore perp prices carry (6 - szDecimals) decimals.
    /// @param _collDecimals  decimals of the collateral token on HyperEVM (9 for USOL).
    /// @param _loanDecimals  decimals of the loan token (6 for USDC).
    constructor(uint32 _perpIndex, uint8 _szDecimals, uint8 _collDecimals, uint8 _loanDecimals) {
        if (_szDecimals > 6 || _collDecimals > 36 || _loanDecimals > 36) revert BadParams();
        uint256 pxDecimals = 6 - _szDecimals;
        // raw / 10^pxDecimals dollars per whole token -> * 10^loanDecimals loan wei / 10^collDecimals collateral wei -> * 1e36
        int256 exp = int256(36 + uint256(_loanDecimals)) - int256(uint256(_collDecimals)) - int256(pxDecimals);
        if (exp < 0 || exp > 60) revert BadParams();
        perpIndex = _perpIndex;
        scale = 10 ** uint256(exp);
    }

    /// @notice Raw HyperCore oracle price of the perp (6 - szDecimals decimals).
    function rawPrice() public view returns (uint256) {
        (bool ok, bytes memory out) = ORACLE_PX.staticcall(abi.encode(perpIndex));
        if (!ok || out.length < 32) revert PrecompileFailed();
        return uint256(abi.decode(out, (uint64)));
    }

    /// @notice Morpho Blue IOracle: loan-wei per collateral-wei, scaled by 1e36.
    function price() external view returns (uint256) {
        uint256 raw = rawPrice();
        if (raw == 0) revert ZeroPrice();
        return raw * scale;
    }
}
