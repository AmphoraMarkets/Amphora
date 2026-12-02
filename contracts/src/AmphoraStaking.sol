// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/**
 * @title AmphoraStaking (safety module)
 * @notice Stake the Amphora token as the first backstop for Amphora's own vault and markets.
 *         - Rewards: the owner (the Amphora Safe) adds protocol revenue (USDC, or tokens bought back) and it is shared
 *           pro rata to staked shares at that moment.
 *         - Risk: if an Amphora vault or market takes bad debt, the Safe can take up to 30% of the staked tokens in one
 *           slash to cover it. Every staker loses the same share; nothing else can move staked tokens.
 *         - Exit: start a 7-day cooldown, then withdraw within the following 2 days. Staking more restarts it.
 *         Shares are not transferable, so the stake behind fee discounts and access tiers cannot be lent around.
 * @dev    Shares use a virtual offset so the first staker cannot skew the share price. Rewards in the staked token are
 *         kept apart from the stake (`totalAssets`), so they are never slashed and never counted as stake.
 */
contract AmphoraStaking {
    using SafeERC20 for IERC20;

    IERC20 public immutable TOKEN;
    uint256 public constant COOLDOWN = 7 days;
    uint256 public constant WINDOW = 2 days;
    uint256 public constant MAX_SLASH_BPS = 3_000;
    uint256 public constant MAX_REWARD_TOKENS = 4;
    uint256 internal constant ACC = 1e36;
    uint256 internal constant VIRTUAL_SHARES = 1e6;

    address public owner;
    address public pendingOwner;

    uint256 public totalShares;
    uint256 public totalAssets; // staked tokens only (rewards excluded)
    mapping(address => uint256) public sharesOf;
    mapping(address => uint256) public cooldownStart;

    address[] public rewardTokens;
    mapping(address => uint256) public accPerShare; // reward token => reward per share, scaled by ACC
    mapping(address => mapping(address => uint256)) public paidPerShare; // token => user => accPerShare at last update
    mapping(address => mapping(address => uint256)) public owed; // token => user => claimable

    event Staked(address indexed user, uint256 assets, uint256 shares);
    event CooldownStarted(address indexed user, uint256 at);
    event Unstaked(address indexed user, uint256 assets, uint256 shares);
    event RewardAdded(address indexed token, uint256 amount, uint256 accPerShare);
    event RewardClaimed(address indexed user, address indexed token, uint256 amount);
    event Slashed(uint256 amount, address indexed to, string reason);
    event RewardTokenAdded(address indexed token);
    event OwnershipTransferStarted(address indexed from, address indexed to);
    event OwnershipTransferred(address indexed from, address indexed to);

    error Unauthorized();
    error ZeroAmount();
    error NotInWindow();
    error TooMuch();
    error NoStakers();
    error UnknownReward();
    error TooManyRewards();
    error Reentrancy();

    modifier onlyOwner() { if (msg.sender != owner) revert Unauthorized(); _; }
    modifier lock() {
        uint256 l; assembly { l := tload(0x41a1f7c5b8e2d3a49c6b0f1e2d3c4b5a69788796a5b4c3d2e1f0a9b8c7d6e5f4) }
        if (l != 0) revert Reentrancy();
        assembly { tstore(0x41a1f7c5b8e2d3a49c6b0f1e2d3c4b5a69788796a5b4c3d2e1f0a9b8c7d6e5f4, 1) }
        _;
        assembly { tstore(0x41a1f7c5b8e2d3a49c6b0f1e2d3c4b5a69788796a5b4c3d2e1f0a9b8c7d6e5f4, 0) }
    }

    constructor(IERC20 token, address owner_) {
        if (address(token) == address(0) || owner_ == address(0)) revert ZeroAmount();
        TOKEN = token;
        owner = owner_;
        emit OwnershipTransferred(address(0), owner_);
    }

    // ---- views -------------------------------------------------------------------------------------------------

    function rewardTokensLength() external view returns (uint256) { return rewardTokens.length; }

    /// @notice Staked tokens behind `user`'s shares right now.
    function assetsOf(address user) public view returns (uint256) {
        uint256 s = sharesOf[user];
        return s == 0 ? 0 : (s * (totalAssets + 1)) / (totalShares + VIRTUAL_SHARES);
    }

    function pending(address user, address token) public view returns (uint256) {
        return owed[token][user] + (sharesOf[user] * (accPerShare[token] - paidPerShare[token][user])) / ACC;
    }

    /// @notice Seconds until `user` may withdraw (0 when the window is open), and whether a cooldown is running at all.
    function cooldownStatus(address user) external view returns (bool started, uint256 opensAt, uint256 closesAt) {
        uint256 c = cooldownStart[user];
        if (c > 0) return (true, c + COOLDOWN, c + COOLDOWN + WINDOW);
        return (false, 0, 0);
    }

    // ---- staking -----------------------------------------------------------------------------------------------

    function _settle(address user) internal {
        uint256 n = rewardTokens.length;
        for (uint256 i; i < n; ++i) {
            address t = rewardTokens[i];
            owed[t][user] = pending(user, t);
            paidPerShare[t][user] = accPerShare[t];
        }
    }

    function stake(uint256 assets) external lock {
        if (assets == 0) revert ZeroAmount();
        _settle(msg.sender);
        uint256 shares = (assets * (totalShares + VIRTUAL_SHARES)) / (totalAssets + 1);
        if (shares == 0) revert ZeroAmount();
        TOKEN.safeTransferFrom(msg.sender, address(this), assets);
        totalAssets += assets;
        totalShares += shares;
        sharesOf[msg.sender] += shares;
        cooldownStart[msg.sender] = 0; // adding stake restarts the exit clock
        emit Staked(msg.sender, assets, shares);
    }

    function startCooldown() external {
        if (sharesOf[msg.sender] == 0) revert ZeroAmount();
        cooldownStart[msg.sender] = block.timestamp;
        emit CooldownStarted(msg.sender, block.timestamp);
    }

    /// @notice Withdraw `shares` (all of them with type(uint256).max) inside the window after the cooldown.
    function unstake(uint256 shares) external lock {
        uint256 c = cooldownStart[msg.sender];
        if (c == 0 || block.timestamp < c + COOLDOWN || block.timestamp > c + COOLDOWN + WINDOW) revert NotInWindow();
        uint256 have = sharesOf[msg.sender];
        if (shares > have) shares = have;
        if (shares == 0) revert ZeroAmount();
        _settle(msg.sender);
        uint256 assets = (shares * (totalAssets + 1)) / (totalShares + VIRTUAL_SHARES);
        sharesOf[msg.sender] = have - shares;
        totalShares -= shares;
        totalAssets -= assets;
        if (sharesOf[msg.sender] == 0) cooldownStart[msg.sender] = 0;
        TOKEN.safeTransfer(msg.sender, assets);
        emit Unstaked(msg.sender, assets, shares);
    }

    function claim() external lock {
        _settle(msg.sender);
        uint256 n = rewardTokens.length;
        for (uint256 i; i < n; ++i) {
            address t = rewardTokens[i];
            uint256 amt = owed[t][msg.sender];
            if (amt == 0) continue;
            owed[t][msg.sender] = 0;
            IERC20(t).safeTransfer(msg.sender, amt);
            emit RewardClaimed(msg.sender, t, amt);
        }
    }

    // ---- revenue in, risk out (Safe only) ------------------------------------------------------------------------

    function addRewardToken(address token) external onlyOwner {
        if (rewardTokens.length >= MAX_REWARD_TOKENS) revert TooManyRewards();
        for (uint256 i; i < rewardTokens.length; ++i) if (rewardTokens[i] == token) return;
        rewardTokens.push(token);
        emit RewardTokenAdded(token);
    }

    /// @notice Share `amount` of a listed reward token among current stakers (pulled from the caller).
    function addReward(address token, uint256 amount) external onlyOwner lock {
        if (amount == 0) revert ZeroAmount();
        if (totalShares == 0) revert NoStakers();
        bool known = false;
        for (uint256 i; i < rewardTokens.length; ++i) if (rewardTokens[i] == token) { known = true; break; }
        if (!known) revert UnknownReward();
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        accPerShare[token] += (amount * ACC) / totalShares;
        emit RewardAdded(token, amount, accPerShare[token]);
    }

    /// @notice Cover bad debt in an Amphora vault or market: move up to 30% of the stake to `to`, pro rata.
    function slash(uint256 amount, address to, string calldata reason) external onlyOwner lock {
        if (amount == 0 || to == address(0)) revert ZeroAmount();
        if (amount * 10_000 > totalAssets * MAX_SLASH_BPS) revert TooMuch();
        totalAssets -= amount;
        TOKEN.safeTransfer(to, amount);
        emit Slashed(amount, to, reason);
    }

    // ---- ownership (two-step) ----------------------------------------------------------------------------------

    function transferOwnership(address to) external onlyOwner { pendingOwner = to; emit OwnershipTransferStarted(owner, to); }
    function acceptOwnership() external {
        if (msg.sender != pendingOwner) revert Unauthorized();
        emit OwnershipTransferred(owner, msg.sender);
        owner = msg.sender;
        pendingOwner = address(0);
    }
}
