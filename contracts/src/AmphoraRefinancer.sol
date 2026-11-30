// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {MarketParams, IMorpho, IERC20} from "./AmphoraMorphoSwap.sol";

/// @dev Morpho's Market struct, as IRMs take it.
struct Market { uint128 totalSupplyAssets; uint128 totalSupplyShares; uint128 totalBorrowAssets; uint128 totalBorrowShares; uint128 lastUpdate; uint128 fee; }

interface IIrm {
    function borrowRateView(MarketParams memory marketParams, Market memory market) external view returns (uint256);
}

interface IOracleR {
    function price() external view returns (uint256);
}

/// @title AmphoraRefinancer
/// @notice Auto-refinance for Morpho Blue borrowers. A borrower approves a set of markets (same collateral and loan
/// token, picked by them) and two limits: how much cheaper the new market must be (in APR points) and the highest LTV
/// they accept there. Amphora's keeper can then move the whole loan to the cheapest approved market in one transaction.
/// @dev Needs `Morpho.setAuthorization(this, true)`. Checked here, not by the keeper:
/// - both markets approved by the borrower, same loan and collateral token, different market;
/// - the new market's borrow rate, after adding this debt, is at least `gapBps` APR below the old market's rate now
///   (both read from each market's own IRM);
/// - the loan's LTV in the new market (its oracle) is at most `maxLtvBps`; Morpho also enforces the LLTV;
/// - the whole position moves (no debt or collateral left behind), only the keeper can run it, no swap is involved
///   and nothing stays in this contract.
contract AmphoraRefinancer {
    // ---- reentrancy lock (transient storage, EIP-1153) -----------------------------------------------------------
    // Every external entry point holds the lock for its whole call, so a token, router or vault called during a run can
    // never re-enter any other entry point. (Flash-loan callbacks keep their own caller and in-run checks.)
    error Reentrancy();
    modifier nonReentrant() { _enter(); _; _exit(); }
    function _enter() private { uint256 l; assembly { l := tload(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae) } if (l != 0) revert Reentrancy(); assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 1) } }
    function _exit() private { assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 0) } }

    IMorpho public immutable MORPHO;
    address public keeper;
    address public owner;

    uint256 private constant YEAR = 365 days;

    struct Rule { uint16 gapBps; uint16 maxLtvBps; bool active; }
    mapping(address => Rule) public rules;
    mapping(address => mapping(bytes32 => bool)) public approved;
    mapping(address => bytes32[]) private lists;

    address private user;
    MarketParams private src_;
    MarketParams private dst_;
    uint256 private shares_;

    error NotKeeper();
    error NotOwner();
    error NotMorpho();
    error NotActive();
    error Busy();
    error BadRule();
    error NotApproved();
    error Mismatch();
    error NoDebt();
    error NotCheaper(uint256 srcRate, uint256 dstRate);
    error LtvTooHigh(uint256 ltvBps, uint256 maxLtvBps);

    event RuleSet(address indexed user, uint16 gapBps, uint16 maxLtvBps, bytes32[] markets);
    event RuleCancelled(address indexed user);
    event Refinanced(address indexed user, bytes32 indexed fromMarket, bytes32 indexed toMarket, uint256 debt, uint256 collateral);

    constructor(IMorpho morpho, address keeper_) {
        require(address(morpho) != address(0) && keeper_ != address(0), "zero address");
        MORPHO = morpho;
        keeper = keeper_;
        owner = msg.sender;
    }

    function id(MarketParams memory m) public pure returns (bytes32) { return keccak256(abi.encode(m)); }
    function marketsOf(address u) external view returns (bytes32[] memory) { return lists[u]; }

    // ---- borrower settings ------------------------------------------------------------------------------------
    /// @param markets Markets the loan may move between (2 to 10). Replaces any previous set.
    /// @param gapBps Minimum saving in APR basis points (e.g. 100 = 1 point), at least 10.
    /// @param maxLtvBps Highest LTV accepted in the new market, between 10% and 95%.
    function setRule(bytes32[] calldata markets, uint16 gapBps, uint16 maxLtvBps) external nonReentrant {
        if (markets.length < 2 || markets.length > 10 || gapBps < 10 || gapBps > 5000 || maxLtvBps < 1000 || maxLtvBps > 9500) revert BadRule();
        _clear(msg.sender);
        for (uint256 i; i < markets.length; ++i) {
            approved[msg.sender][markets[i]] = true;
            lists[msg.sender].push(markets[i]);
        }
        rules[msg.sender] = Rule(gapBps, maxLtvBps, true);
        emit RuleSet(msg.sender, gapBps, maxLtvBps, markets);
    }

    function cancel() external nonReentrant {
        _clear(msg.sender);
        delete rules[msg.sender];
        emit RuleCancelled(msg.sender);
    }

    // ---- views used by the keeper and the checks ----------------------------------------------------------------
    /// @notice Per-second borrow rate of `m` with `extraDebt` more borrowed (0 for the rate now).
    function rateWith(MarketParams memory m, uint256 extraDebt) public view returns (uint256) {
        (uint128 tsa, uint128 tss, uint128 tba, uint128 tbs, uint128 lu, uint128 fee) = MORPHO.market(id(m));
        Market memory k = Market(tsa, tss, uint128(uint256(tba) + extraDebt), tbs, lu, fee);
        return IIrm(m.irm).borrowRateView(m, k);
    }

    // ---- keeper -----------------------------------------------------------------------------------------------
    function refinance(MarketParams calldata src, MarketParams calldata dst, address u) external nonReentrant {
        if (msg.sender != keeper) revert NotKeeper();
        if (user != address(0)) revert Busy();
        user = u; // lock before any external call
        Rule memory r = rules[u];
        bytes32 si = id(src);
        bytes32 di = id(dst);
        if (!r.active || !approved[u][si] || !approved[u][di]) revert NotApproved();
        if (si == di || src.loanToken != dst.loanToken || src.collateralToken != dst.collateralToken) revert Mismatch();

        MORPHO.accrueInterest(src);
        MORPHO.accrueInterest(dst);
        (, uint128 shares, uint128 coll) = MORPHO.position(si, u);
        if (shares == 0) revert NoDebt();
        uint256 debt = _debt(si, shares);
        _checkCheaper(src, dst, debt, r.gapBps);

        src_ = src;
        dst_ = dst;
        shares_ = shares;
        MORPHO.flashLoan(src.loanToken, debt, "");
        user = address(0);
        delete shares_;

        _finish(si, dst, u, r.maxLtvBps);
        _sweep(src.loanToken, u);
        _sweep(src.collateralToken, u);
        emit Refinanced(u, si, di, debt, coll);
    }

    function onMorphoFlashLoan(uint256 assets, bytes calldata) external {
        if (msg.sender != address(MORPHO)) revert NotMorpho();
        address u = user;
        if (u == address(0)) revert NotActive();
        MarketParams memory s = src_;
        MarketParams memory d = dst_;
        _approve(s.loanToken, address(MORPHO), assets);
        MORPHO.repay(s, 0, shares_, u, "");
        (, , uint128 coll) = MORPHO.position(id(s), u);
        MORPHO.withdrawCollateral(s, coll, u, address(this));
        _approve(s.collateralToken, address(MORPHO), coll);
        MORPHO.supplyCollateral(d, coll, u, "");
        MORPHO.borrow(d, assets, 0, u, address(this));
        _approve(s.loanToken, address(MORPHO), assets);
    }

    // ---- admin ------------------------------------------------------------------------------------------------
    function setKeeper(address k) external nonReentrant {
        if (msg.sender != owner) revert NotOwner();
        require(k != address(0), "zero address");
        keeper = k;
    }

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
    /// @dev Nothing left in the old market, and the new LTV within the borrower's limit.
    function _finish(bytes32 si, MarketParams calldata dst, address u, uint16 maxLtvBps) private view {
        (, uint128 left, uint128 leftColl) = MORPHO.position(si, u);
        if (left != 0 || leftColl != 0) revert Mismatch();
        uint256 ltv = _ltvBps(dst, u);
        if (ltv > maxLtvBps) revert LtvTooHigh(ltv, maxLtvBps);
    }

    function _checkCheaper(MarketParams calldata src, MarketParams calldata dst, uint256 debt, uint16 gapBps) private view {
        uint256 rs = rateWith(src, 0);
        uint256 rd = rateWith(dst, debt);
        uint256 gap = (uint256(gapBps) * 1e14) / YEAR; // APR basis points to a per-second WAD rate
        if (rd + gap > rs) revert NotCheaper(rs, rd);
    }

    function _debt(bytes32 i, uint256 shares) private view returns (uint256) {
        (, , uint128 tba, uint128 tbs, , ) = MORPHO.market(i);
        return (shares * (uint256(tba) + 1) + (uint256(tbs) + 1e6) - 1) / (uint256(tbs) + 1e6);
    }

    function _ltvBps(MarketParams memory m, address u) private view returns (uint256) {
        bytes32 i = id(m);
        (, uint128 shares, uint128 coll) = MORPHO.position(i, u);
        uint256 value = (uint256(coll) * IOracleR(m.oracle).price()) / 1e36;
        return value == 0 ? type(uint256).max : (_debt(i, shares) * 10_000) / value;
    }

    function _clear(address u) private {
        bytes32[] storage l = lists[u];
        for (uint256 i; i < l.length; ++i) delete approved[u][l[i]];
        delete lists[u];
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
