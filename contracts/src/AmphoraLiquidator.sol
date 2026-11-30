// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {MarketParams, IERC20} from "./AmphoraMorphoSwap.sol";

interface IMorphoLiquidate {
    function liquidate(MarketParams memory marketParams, address borrower, uint256 seizedAssets, uint256 repaidShares, bytes memory data) external returns (uint256, uint256);
}

/// @title AmphoraLiquidator
/// @notice Amphora's Morpho Blue liquidator on HyperEVM. Needs no capital: Morpho sends the seized collateral first and
/// calls `onMorphoLiquidate`, where it is sold for the loan token on the fixed router; Morpho then pulls the repaid
/// amount and the liquidation bonus that remains goes to the beneficiary (Amphora's treasury).
/// Only the keeper starts a liquidation, only Morpho can call back and only during a run, every run must clear
/// `minProfit`, and all balances are swept out in the same transaction.
contract AmphoraLiquidator {
    // ---- reentrancy lock (transient storage, EIP-1153) -----------------------------------------------------------
    // Every external entry point holds the lock for its whole call, so a token, router or vault called during a run can
    // never re-enter any other entry point. (Flash-loan callbacks keep their own caller and in-run checks.)
    error Reentrancy();
    modifier nonReentrant() { _enter(); _; _exit(); }
    function _enter() private { uint256 l; assembly { l := tload(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae) } if (l != 0) revert Reentrancy(); assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 1) } }
    function _exit() private { assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 0) } }

    IMorphoLiquidate public immutable MORPHO;
    address public immutable ROUTER;
    address public keeper;
    address public beneficiary;
    address public owner;

    /// @dev Collateral token of the liquidation in progress (zero when idle); doubles as the reentrancy lock.
    address private active;
    bytes private route;

    error NotKeeper();
    error NotOwner();
    error NotMorpho();
    error NotActive();
    error Busy();
    error SwapFailed();
    error TooLittleProfit(uint256 profit, uint256 minProfit);

    event Liquidated(bytes32 indexed market, address indexed borrower, uint256 seized, uint256 repaid, uint256 profit);

    constructor(IMorphoLiquidate morpho, address router, address keeper_, address beneficiary_) {
        require(address(morpho) != address(0) && router != address(0) && keeper_ != address(0) && beneficiary_ != address(0), "zero address");
        MORPHO = morpho;
        ROUTER = router;
        keeper = keeper_;
        beneficiary = beneficiary_;
        owner = msg.sender;
    }

    /// @param seizedAssets Collateral to seize (Morpho caps it so the repayment never exceeds the debt).
    /// @param swapData Router calldata selling the seized collateral for the loan token, to this contract.
    /// @param minProfit Loan token that must remain after Morpho is repaid, or everything reverts.
    function run(MarketParams calldata m, address borrower, uint256 seizedAssets, bytes calldata swapData, uint256 minProfit) external nonReentrant returns (uint256 profit) {
        if (msg.sender != keeper) revert NotKeeper();
        if (active != address(0)) revert Busy();
        active = m.collateralToken;
        route = swapData;
        uint256 before = IERC20(m.loanToken).balanceOf(address(this));
        (, uint256 repaid) = MORPHO.liquidate(m, borrower, seizedAssets, 0, abi.encode(m.loanToken));
        active = address(0);
        delete route;
        _approve(m.loanToken, address(MORPHO), 0);
        profit = IERC20(m.loanToken).balanceOf(address(this)) - before;
        if (profit < minProfit) revert TooLittleProfit(profit, minProfit);
        _sweep(m.loanToken);
        _sweep(m.collateralToken);
        emit Liquidated(keccak256(abi.encode(m)), borrower, seizedAssets, repaid, profit);
    }

    /// @notice Morpho's liquidation callback: the seized collateral is here; sell it and approve the repayment.
    function onMorphoLiquidate(uint256 repaidAssets, bytes calldata data) external {
        if (msg.sender != address(MORPHO)) revert NotMorpho();
        address coll = active;
        if (coll == address(0)) revert NotActive();
        address loan = abi.decode(data, (address));
        uint256 bal = IERC20(coll).balanceOf(address(this));
        _approve(coll, ROUTER, bal);
        (bool ok, ) = ROUTER.call(route);
        if (!ok) revert SwapFailed();
        _approve(coll, ROUTER, 0);
        _approve(loan, address(MORPHO), repaidAssets);
    }

    function setKeeper(address k) external nonReentrant { if (msg.sender != owner) revert NotOwner(); require(k != address(0), "zero address"); keeper = k; }
    function setBeneficiary(address b) external nonReentrant { if (msg.sender != owner) revert NotOwner(); require(b != address(0), "zero address"); beneficiary = b; }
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

    /// @notice Sends anything left here (dust, mistaken transfers) to the beneficiary.
    function sweep(address token) external nonReentrant { if (msg.sender != owner && msg.sender != keeper) revert NotKeeper(); _sweep(token); }

    function _sweep(address token) private {
        uint256 b = IERC20(token).balanceOf(address(this));
        if (b == 0) return;
        (bool ok, bytes memory r) = token.call(abi.encodeCall(IERC20.transfer, (beneficiary, b)));
        require(ok && (r.length == 0 || abi.decode(r, (bool))), "transfer");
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
}
