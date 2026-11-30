// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IERC20P {
    function balanceOf(address) external view returns (uint256);
    function approve(address, uint256) external returns (bool);
    function transfer(address, uint256) external returns (bool);
}

interface IPreLiquidation {
    function preLiquidate(address borrower, uint256 seizedAssets, uint256 repaidShares, bytes calldata data)
        external
        returns (uint256, uint256);
}

/// @title AmphoraPreLiquidator
/// @notice Keeper for Morpho pre-liquidations ("soft liquidation") on HyperEVM. It needs no capital: Morpho's
/// PreLiquidation sends the seized collateral first and calls `onPreLiquidate`, where the collateral is swapped to
/// the loan token on the configured router; PreLiquidation then pulls the repaid amount and the rest is profit.
/// Only the keeper may start a pre-liquidation, only the PreLiquidation contract being called may call back, and
/// every balance is swept to the beneficiary in the same transaction.
contract AmphoraPreLiquidator {
    // ---- reentrancy lock (transient storage, EIP-1153) -----------------------------------------------------------
    // Every external entry point holds the lock for its whole call, so a token, router or vault called during a run can
    // never re-enter any other entry point. (Flash-loan callbacks keep their own caller and in-run checks.)
    error Reentrancy();
    modifier nonReentrant() { _enter(); _; _exit(); }
    function _enter() private { uint256 l; assembly { l := tload(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae) } if (l != 0) revert Reentrancy(); assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 1) } }
    function _exit() private { assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 0) } }

    address public immutable ROUTER;
    address public keeper;
    address public beneficiary;
    address public owner;

    /// @dev The PreLiquidation contract of the operation in progress (0 when idle). Doubles as a reentrancy lock.
    address private active;

    error NotKeeper();
    error NotOwner();
    error NotActive();
    error Busy();
    error SwapFailed();
    error TooLittleProfit(uint256 profit, uint256 minProfit);

    event PreLiquidated(address indexed preLiquidation, address indexed borrower, uint256 repaidAssets, uint256 profit);

    constructor(address router, address keeper_, address beneficiary_) {
        require(router != address(0) && keeper_ != address(0) && beneficiary_ != address(0), "zero address");
        ROUTER = router;
        keeper = keeper_;
        beneficiary = beneficiary_;
        owner = msg.sender;
    }

    function setKeeper(address k) external nonReentrant {
        if (msg.sender != owner) revert NotOwner();
        require(k != address(0), "zero address");
        keeper = k;
    }

    function setBeneficiary(address b) external nonReentrant {
        if (msg.sender != owner) revert NotOwner();
        require(b != address(0), "zero address");
        beneficiary = b;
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

    /// @param pl PreLiquidation contract for the market.
    /// @param borrower Position to pre-liquidate (must have authorized `pl` on Morpho).
    /// @param repaidShares Borrow shares to repay (within the close factor `pl` allows at the current LTV).
    /// @param collateral Collateral token of the market; loan Loan token of the market.
    /// @param swap Router calldata that swaps the seized collateral into the loan token, to this contract.
    /// @param minProfit Loan-token amount that must be left after repaying, or the whole call reverts.
    function run(
        IPreLiquidation pl,
        address borrower,
        uint256 repaidShares,
        address collateral,
        address loan,
        bytes calldata swap,
        uint256 minProfit
    ) external nonReentrant returns (uint256 profit) {
        if (msg.sender != keeper) revert NotKeeper();
        if (active != address(0)) revert Busy();
        active = address(pl);
        uint256 before = IERC20P(loan).balanceOf(address(this));
        _approve(loan, address(pl), type(uint256).max);
        (, uint256 repaidAssets) = pl.preLiquidate(borrower, 0, repaidShares, abi.encode(collateral, loan, swap));
        _approve(loan, address(pl), 0);
        active = address(0);
        profit = IERC20P(loan).balanceOf(address(this)) - before;
        if (profit < minProfit) revert TooLittleProfit(profit, minProfit);
        _sweep(loan);
        _sweep(collateral);
        emit PreLiquidated(address(pl), borrower, repaidAssets, profit);
    }

    /// @notice Called by PreLiquidation after the seized collateral arrived and before it pulls `repaidAssets`.
    function onPreLiquidate(uint256, bytes calldata data) external {
        if (msg.sender != active || active == address(0)) revert NotActive();
        (address collateral,, bytes memory swap) = abi.decode(data, (address, address, bytes));
        uint256 bal = IERC20P(collateral).balanceOf(address(this));
        _approve(collateral, ROUTER, bal);
        (bool ok,) = ROUTER.call(swap);
        if (!ok) revert SwapFailed();
        _approve(collateral, ROUTER, 0);
    }

    /// @notice Anything left here (dust, mistaken transfers) can be sent to the beneficiary by the owner or keeper.
    function sweep(address token) external nonReentrant {
        if (msg.sender != owner && msg.sender != keeper) revert NotKeeper();
        _sweep(token);
    }

    function _sweep(address token) private {
        uint256 b = IERC20P(token).balanceOf(address(this));
        if (b == 0) return;
        (bool ok, bytes memory r) = token.call(abi.encodeCall(IERC20P.transfer, (beneficiary, b)));
        require(ok && (r.length == 0 || abi.decode(r, (bool))), "transfer");
    }

    function _approve(address token, address spender, uint256 amount) private {
        (bool ok, bytes memory r) = token.call(abi.encodeCall(IERC20P.approve, (spender, amount)));
        if (!ok || (r.length != 0 && !abi.decode(r, (bool)))) {
            (ok, r) = token.call(abi.encodeCall(IERC20P.approve, (spender, 0)));
            require(ok && (r.length == 0 || abi.decode(r, (bool))), "approve 0");
            (ok, r) = token.call(abi.encodeCall(IERC20P.approve, (spender, amount)));
            require(ok && (r.length == 0 || abi.decode(r, (bool))), "approve");
        }
    }
}
