// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

/**
 * @title AmphoraRiskOracle
 * @notice Publishes Amphora's depth-based risk limits on-chain so any protocol can read them.
 *         Values come from live HyperCore order-book depth, computed off-chain by Amphora's risk engine.
 * @dev    The updater is a hot key. To limit what a leaked key can do, limits can always be LOWERED at once,
 *         but each RAISE is capped at `maxRaiseBps` and allowed only once per `raiseCooldown` per asset.
 *         Readers should also check `updatedAt` against their own freshness bound.
 */
contract AmphoraRiskOracle {
    struct Risk {
        uint16 safeLtvBps;   // e.g. 5800 = 58%
        uint16 liqBps;       // suggested liquidation threshold
        uint8 tier;          // 0 too thin, 1 thin, 2 moderate, 3 deep
        uint64 bidDepth2Usd; // bids within 2% of mid, whole dollars
        uint40 updatedAt;
    }

    uint16 public constant MAX_LTV_BPS = 7_000;
    uint16 public immutable maxRaiseBps;
    uint32 public immutable raiseCooldown;

    address public owner;
    address public pendingOwner;
    address public updater;

    mapping(bytes32 => Risk) internal risk;
    mapping(bytes32 => uint40) public lastRaiseAt;
    bytes32[] public assets;
    mapping(bytes32 => bool) internal listed;

    event RiskPosted(bytes32 indexed asset, uint16 safeLtvBps, uint16 liqBps, uint8 tier, uint64 bidDepth2Usd);
    event RaiseClamped(bytes32 indexed asset, uint16 requested, uint16 applied);
    event UpdaterSet(address updater);
    event OwnershipProposed(address pendingOwner);
    event OwnershipAccepted(address owner);

    error NotAuthorized();
    error BadParams();

    constructor(address _owner, address _updater, uint16 _maxRaiseBps, uint32 _raiseCooldown) {
        if (_owner == address(0) || _maxRaiseBps == 0 || _maxRaiseBps > 2_000) revert BadParams();
        owner = _owner; updater = _updater; maxRaiseBps = _maxRaiseBps; raiseCooldown = _raiseCooldown;
    }

    /// @notice Asset key for a symbol, e.g. key("HYPE").
    function key(string calldata symbol) public pure returns (bytes32) { return keccak256(bytes(symbol)); }

    function post(bytes32[] calldata ids, Risk[] calldata values) external {
        if (msg.sender != updater) revert NotAuthorized();
        if (ids.length != values.length) revert BadParams();
        for (uint256 i; i < ids.length; ++i) {
            Risk calldata v = values[i];
            if (v.safeLtvBps > MAX_LTV_BPS || (v.safeLtvBps > 0 && v.liqBps <= v.safeLtvBps) || v.liqBps >= 10_000 || v.tier > 3) revert BadParams();
            bytes32 id = ids[i];
            Risk storage cur = risk[id];
            uint16 ltv = v.safeLtvBps;
            if (cur.updatedAt != 0 && ltv > cur.safeLtvBps) {
                // Raises are rate-limited: within the cooldown the value holds; after it, at most maxRaiseBps.
                uint16 allowed = block.timestamp < uint256(lastRaiseAt[id]) + raiseCooldown ? cur.safeLtvBps : cur.safeLtvBps + maxRaiseBps;
                if (ltv > allowed) { emit RaiseClamped(id, ltv, allowed); ltv = allowed; }
                if (ltv > cur.safeLtvBps) lastRaiseAt[id] = uint40(block.timestamp);
            }
            uint16 liq = v.liqBps - (v.safeLtvBps - ltv); // keep the same buffer above a clamped LTV
            risk[id] = Risk(ltv, ltv == 0 ? 0 : liq, v.tier, v.bidDepth2Usd, uint40(block.timestamp));
            if (!listed[id]) { listed[id] = true; assets.push(id); }
            emit RiskPosted(id, ltv, ltv == 0 ? 0 : liq, v.tier, v.bidDepth2Usd);
        }
    }

    /// @notice Latest limits for an asset key. `updatedAt == 0` means never posted.
    function latest(bytes32 id) external view returns (Risk memory) { return risk[id]; }

    /// @notice Safe LTV in bps if posted within `maxAge` seconds, else 0 (treat as not borrowable).
    function safeLtvBps(bytes32 id, uint256 maxAge) external view returns (uint16) {
        Risk memory r = risk[id];
        if (r.updatedAt == 0 || block.timestamp - r.updatedAt > maxAge) return 0;
        return r.safeLtvBps;
    }

    function assetCount() external view returns (uint256) { return assets.length; }

    function setUpdater(address u) external { if (msg.sender != owner) revert NotAuthorized(); updater = u; emit UpdaterSet(u); }
    function proposeOwner(address p) external { if (msg.sender != owner) revert NotAuthorized(); pendingOwner = p; emit OwnershipProposed(p); }
    function acceptOwnership() external { if (msg.sender != pendingOwner) revert NotAuthorized(); owner = pendingOwner; pendingOwner = address(0); emit OwnershipAccepted(owner); }
}
