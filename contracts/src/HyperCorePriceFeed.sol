// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IPriceFeed} from "./AmphoraMarket.sol";

/**
 * @title HyperCorePriceFeed
 * @notice IPriceFeed for AmphoraMarket, read from HyperCore's oracle precompile on HyperEVM.
 *         Returns the price of one whole collateral token in raw loan-token units, scaled by 1e18,
 *         assuming the loan token is a USD stablecoin at $1.
 * @dev    The precompile reflects HyperCore state in the current block, so `updatedAt` is the block time.
 *         If the oracle price and the mark price disagree by more than `maxDeviationBps`, or either is zero,
 *         it reports `updatedAt = 0`; AmphoraMarket then treats the price as stale and pauses borrows,
 *         collateral withdrawals with debt, and liquidations until the two agree again.
 */
contract HyperCorePriceFeed is IPriceFeed {
    address internal constant MARK_PX = 0x0000000000000000000000000000000000000806;
    address internal constant ORACLE_PX = 0x0000000000000000000000000000000000000807;

    uint32 public immutable perpIndex;
    uint256 internal immutable scale; // turns a raw precompile price into raw loan units * 1e18
    uint256 public immutable maxDeviationBps;

    error BadParams();
    error PrecompileFailed();

    /// @param _perpIndex   HyperCore perp index (e.g. 159 for HYPE, 0 for BTC).
    /// @param _szDecimals  that perp's szDecimals; HyperCore prices carry (6 - szDecimals) decimals.
    /// @param _loanDecimals decimals of the loan token (6 for USDC).
    /// @param _maxDeviationBps largest oracle vs mark gap accepted, e.g. 200 = 2%.
    constructor(uint32 _perpIndex, uint8 _szDecimals, uint8 _loanDecimals, uint256 _maxDeviationBps) {
        if (_szDecimals > 6 || _maxDeviationBps == 0 || _maxDeviationBps > 2_000) revert BadParams();
        perpIndex = _perpIndex;
        uint256 pxDecimals = 6 - _szDecimals;
        // price_raw / 10^pxDecimals dollars -> * 10^loanDecimals raw loan units -> * 1e18
        scale = (10 ** uint256(_loanDecimals) * 1e18) / 10 ** pxDecimals;
        maxDeviationBps = _maxDeviationBps;
    }

    function _read(address precompile) internal view returns (uint256) {
        (bool ok, bytes memory out) = precompile.staticcall(abi.encode(perpIndex));
        if (!ok || out.length < 32) revert PrecompileFailed();
        return uint256(abi.decode(out, (uint64)));
    }

    function latestPrice() external view returns (uint256 price, uint256 updatedAt) {
        uint256 oracle = _read(ORACLE_PX);
        uint256 mark = _read(MARK_PX);
        price = oracle * scale;
        if (oracle == 0 || mark == 0) return (price, 0);
        uint256 diff = oracle > mark ? oracle - mark : mark - oracle;
        if (diff * 10_000 > oracle * maxDeviationBps) return (price, 0);
        return (price, block.timestamp);
    }
}

interface IExchangeRate {
    /// @notice HYPE per one whole kHYPE, 1e18-scaled (Kinetiq StakingAccountant.kHYPEToHYPE(1e18)).
    function kHYPEToHYPE(uint256 amount) external view returns (uint256);
}

/**
 * @title LstPriceFeed
 * @notice Prices a liquid staking token (e.g. kHYPE) as base price x on-chain exchange rate.
 * @dev    Uses the redemption rate, not the LST's market price: a depeg on DEXes is NOT reflected.
 *         Pair it with a conservative LTV for the LST. Staleness follows the base feed.
 */
contract LstPriceFeed is IPriceFeed {
    IPriceFeed public immutable base;
    IExchangeRate public immutable rateSource;
    uint256 public immutable maxRate; // sanity cap on the exchange rate, 1e18-scaled

    error BadRate();

    constructor(IPriceFeed _base, IExchangeRate _rate, uint256 _maxRate) {
        base = _base;
        rateSource = _rate;
        maxRate = _maxRate;
    }

    function latestPrice() external view returns (uint256 price, uint256 updatedAt) {
        (uint256 p, uint256 t) = base.latestPrice();
        uint256 r = rateSource.kHYPEToHYPE(1e18);
        if (r < 1e18 / 2 || r > maxRate) revert BadRate();
        return ((p * r) / 1e18, t);
    }
}
