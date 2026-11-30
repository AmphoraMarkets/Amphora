// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IMorpho, IERC20} from "./AmphoraMorphoSwap.sol";

interface IFelixBorrowerOps {
    function adjustTrove(uint256 troveId, uint256 collChange, bool isCollIncrease, uint256 debtChange, bool isDebtIncrease, uint256 maxUpfrontFee) external;
    function closeTrove(uint256 troveId) external;
    function removeManagerReceiverOf(uint256 troveId) external view returns (address manager, address receiver);
    function addManagerOf(uint256 troveId) external view returns (address);
}
struct LatestTroveData { uint256 entireDebt; uint256 entireColl; uint256 redistBoldDebtGain; uint256 redistCollGain; uint256 accruedInterest; uint256 recordedDebt; uint256 annualInterestRate; uint256 weightedRecordedDebt; uint256 accruedBatchManagementFee; uint256 lastInterestRateAdjTime; }
interface IFelixTroveManager { function getLatestTroveData(uint256 troveId) external view returns (LatestTroveData memory); }
interface ITroveNFT { function ownerOf(uint256 tokenId) external view returns (address); }
interface IFelixPriceFeed { function fetchPrice() external returns (uint256, bool); }

/// @title AmphoraFelixGuard
/// @notice Auto-protect and stop-loss / take-profit for Felix troves (Liquity V2 fork on HyperEVM). A trove owner makes
/// this contract the trove's add manager and remove manager (with itself as receiver) and stores a guard:
///  - protect: when the trove's collateral ratio falls to `triggerIcr`, repay part of the debt with part of the
///    collateral so the ratio comes back to about `targetIcr`;
///  - stop / take: when the branch price reaches `stopPrice` (or `takePrice`), close the trove and return what is left
///    in USDC.
/// @dev feUSD has no deep flash-loan source, so runs flash-borrow USDC from Morpho (free), swap it to feUSD, repay the
/// trove, take collateral out, and swap that collateral to USDC to pay the flash loan back. Enforced here, not by the
/// keeper: the trigger, the ratio band after a protect run, both swap prices against the branch oracle minus the
/// owner's slippage, only whitelisted branches, the fixed router, keeper-only runs, payouts only to the current trove
/// owner who set the guard, and nothing left in the contract.
contract AmphoraFelixGuard {
    // ---- reentrancy lock (transient storage, EIP-1153) -----------------------------------------------------------
    // Every external entry point holds the lock for its whole call, so a token, router or vault called during a run can
    // never re-enter any other entry point. (Flash-loan callbacks keep their own caller and in-run checks.)
    error Reentrancy();
    modifier nonReentrant() { _enter(); _; _exit(); }
    function _enter() private { uint256 l; assembly { l := tload(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae) } if (l != 0) revert Reentrancy(); assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 1) } }
    function _exit() private { assembly { tstore(0x31c6c7393faaf303028cab20bcb91d80b9399a841547c572d96a828bc127ffae, 0) } }

    IMorpho public immutable MORPHO;
    address public immutable ROUTER;
    address public immutable USDC;
    address public immutable FEUSD;
    address public keeper;
    address public owner;

    struct Branch { address bo; address tm; address nft; address feed; address coll; }
    mapping(uint256 => Branch) public branches;

    uint256 public constant ICR_BAND = 0.1e18;
    uint256 public constant MAX_SLIPPAGE_BPS = 500;

    struct Guard { address owner; uint64 triggerIcr; uint64 targetIcr; uint128 stopPrice; uint128 takePrice; uint16 slippageBps; bool active; }
    /// @notice branch => trove id => guard. Ratios and prices in 1e18.
    mapping(uint256 => mapping(uint256 => Guard)) public guards;

    enum Op { Protect, Close }
    struct Run { uint256 branch; uint256 troveId; address payee; uint256 collOut; uint256 price; uint16 slip; Op op; }
    Run private run_;
    bytes private routeIn;
    bytes private routeOut;

    error NotKeeper();
    error NotOwner();
    error NotTroveOwner();
    error NotMorpho();
    error NotActive();
    error Busy();
    error BadGuard();
    error NoGuard();
    error BranchNotAllowed();
    error NotManager();
    error NotTriggered();
    error OutsideTarget(uint256 icr);
    error SwapFailed();
    error TooLittleOut(uint256 got, uint256 min);
    error Shortfall(uint256 got, uint256 owed);

    event GuardSet(address indexed owner, uint256 indexed branch, uint256 indexed troveId);
    event GuardCancelled(uint256 indexed branch, uint256 indexed troveId);
    event Protected(uint256 indexed branch, uint256 indexed troveId, uint256 icrBefore, uint256 icrAfter, uint256 collSold, uint256 debtRepaid);
    event Closed(uint256 indexed branch, uint256 indexed troveId, bool takeProfit, uint256 price, uint256 collSold, uint256 usdcReturned);

    constructor(IMorpho morpho, address router, address usdc, address feusd, address keeper_) {
        require(address(morpho) != address(0) && router != address(0) && usdc != address(0) && feusd != address(0) && keeper_ != address(0), "zero address");
        MORPHO = morpho; ROUTER = router; USDC = usdc; FEUSD = feusd; keeper = keeper_; owner = msg.sender;
    }

    // ---- admin ----------------------------------------------------------------------------------------------
    function allowBranch(uint256 id, Branch calldata b) external nonReentrant { if (msg.sender != owner) revert NotOwner(); branches[id] = b; }
    function setKeeper(address k) external nonReentrant { if (msg.sender != owner) revert NotOwner(); require(k != address(0), "zero"); keeper = k; }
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

    // ---- trove owner ----------------------------------------------------------------------------------------
    /// @param triggerIcr Ratio (1e18) at which to deleverage, 0 = no protect. @param targetIcr Ratio to bring it back to.
    function setGuard(uint256 branch, uint256 troveId, uint64 triggerIcr, uint64 targetIcr, uint128 stopPrice, uint128 takePrice, uint16 slippageBps) external nonReentrant {
        Branch memory b = branches[branch];
        if (b.bo == address(0)) revert BranchNotAllowed();
        if (ITroveNFT(b.nft).ownerOf(troveId) != msg.sender) revert NotTroveOwner();
        bool protect = triggerIcr != 0;
        if (!protect && stopPrice == 0 && takePrice == 0) revert BadGuard();
        if (protect && (triggerIcr < 1.05e18 || uint256(targetIcr) < uint256(triggerIcr) + ICR_BAND)) revert BadGuard();
        if (stopPrice != 0 && takePrice != 0 && takePrice <= stopPrice) revert BadGuard();
        if (slippageBps == 0 || slippageBps > MAX_SLIPPAGE_BPS) revert BadGuard();
        guards[branch][troveId] = Guard(msg.sender, triggerIcr, targetIcr, stopPrice, takePrice, slippageBps, true);
        emit GuardSet(msg.sender, branch, troveId);
    }
    function cancelGuard(uint256 branch, uint256 troveId) external nonReentrant {
        if (ITroveNFT(branches[branch].nft).ownerOf(troveId) != msg.sender) revert NotTroveOwner();
        delete guards[branch][troveId];
        emit GuardCancelled(branch, troveId);
    }

    // ---- views ----------------------------------------------------------------------------------------------
    function state(uint256 branch, uint256 troveId) public returns (uint256 debt, uint256 coll, uint256 price, uint256 icr) {
        Branch memory b = branches[branch];
        LatestTroveData memory t = IFelixTroveManager(b.tm).getLatestTroveData(troveId);
        (price, ) = IFelixPriceFeed(b.feed).fetchPrice();
        debt = t.entireDebt; coll = t.entireColl;
        icr = debt == 0 ? type(uint256).max : (coll * price) / debt;
    }

    // ---- keeper ---------------------------------------------------------------------------------------------
    /// @param flashUsdc USDC to flash-borrow and swap to feUSD (exactly what `swapIn` sells).
    /// @param collOut Collateral to take out and sell (exactly what `swapOut` sells for USDC).
    function protect(uint256 branch, uint256 troveId, uint256 flashUsdc, bytes calldata swapIn, uint256 collOut, bytes calldata swapOut) external nonReentrant {
        Guard memory g = _start(branch, troveId);
        (, , uint256 price, uint256 icr) = state(branch, troveId);
        if (g.triggerIcr == 0 || icr > g.triggerIcr) revert NotTriggered();
        run_ = Run(branch, troveId, g.owner, collOut, price, g.slippageBps, Op.Protect);
        routeIn = swapIn; routeOut = swapOut;
        MORPHO.flashLoan(USDC, flashUsdc, "");
        (, , , uint256 icrAfter) = state(branch, troveId);
        if (icrAfter + ICR_BAND < g.targetIcr || icrAfter > uint256(g.targetIcr) + ICR_BAND) revert OutsideTarget(icrAfter);
        emit Protected(branch, troveId, icr, icrAfter, collOut, 0);
        _end(g.owner, branches[branch].coll);
    }

    function close(uint256 branch, uint256 troveId, uint256 flashUsdc, bytes calldata swapIn, bytes calldata swapOut) external nonReentrant {
        Guard memory g = _start(branch, troveId);
        (bool take, uint256 coll, uint256 price) = _closeTrigger(g, branch, troveId);
        run_ = Run(branch, troveId, g.owner, coll, price, g.slippageBps, Op.Close);
        routeIn = swapIn; routeOut = swapOut;
        MORPHO.flashLoan(USDC, flashUsdc, "");
        delete guards[branch][troveId];
        uint256 returned = _end(g.owner, branches[branch].coll);
        emit Closed(branch, troveId, take, price, coll, returned);
    }

    function _closeTrigger(Guard memory g, uint256 branch, uint256 troveId) private returns (bool take, uint256 coll, uint256 price) {
        (, coll, price, ) = state(branch, troveId);
        bool stop = g.stopPrice != 0 && price <= g.stopPrice;
        take = g.takePrice != 0 && price >= g.takePrice;
        if (!stop && !take) revert NotTriggered();
    }

    function onMorphoFlashLoan(uint256 assets, bytes calldata) external {
        if (msg.sender != address(MORPHO)) revert NotMorpho();
        if (run_.payee == address(0)) revert NotActive();
        uint256 fe = _buyFeUsd(assets);
        uint256 sell = _repay(fe);
        _sellColl(sell, assets);
    }

    /// @dev 1. USDC → feUSD, at no worse than 1:1 minus slippage (feUSD is a dollar stablecoin).
    function _buyFeUsd(uint256 assets) private returns (uint256 fe) {
        fe = _swap(USDC, FEUSD, assets, routeIn);
        uint256 minFe = (assets * 1e12 * (10_000 - run_.slip)) / 10_000;
        if (fe < minFe) revert TooLittleOut(fe, minFe);
    }

    /// @dev 2. Repay (protect) or close as the trove's remove manager; the collateral comes to this contract.
    function _repay(uint256 fe) private returns (uint256 sell) {
        Run memory r = run_;
        Branch memory b = branches[r.branch];
        uint256 c0 = IERC20(b.coll).balanceOf(address(this));
        _approve(FEUSD, b.bo, fe); // Felix burns repaid feUSD directly; the allowance only matters for forks that pull it
        if (r.op == Op.Protect) IFelixBorrowerOps(b.bo).adjustTrove(r.troveId, r.collOut, false, fe, false, 0);
        else IFelixBorrowerOps(b.bo).closeTrove(r.troveId);
        uint256 got = IERC20(b.coll).balanceOf(address(this)) - c0;
        sell = r.op == Op.Protect ? r.collOut : got;
        _approve(FEUSD, b.bo, 0);
    }

    /// @dev 3. Collateral → USDC at no worse than the branch oracle minus slippage; must cover the flash loan.
    function _sellColl(uint256 sell, uint256 assets) private {
        Run memory r = run_;
        uint256 usdc = _swap(branches[r.branch].coll, USDC, sell, routeOut);
        uint256 minUsdc = ((sell * r.price) / 1e30) * (10_000 - r.slip) / 10_000;
        if (usdc < minUsdc) revert TooLittleOut(usdc, minUsdc);
        uint256 bal = IERC20(USDC).balanceOf(address(this));
        if (bal < assets) revert Shortfall(bal, assets);
        _approve(USDC, address(MORPHO), assets);
    }

    // ---- internals ------------------------------------------------------------------------------------------
    function _start(uint256 branch, uint256 troveId) private view returns (Guard memory g) {
        if (msg.sender != keeper) revert NotKeeper();
        if (run_.payee != address(0)) revert Busy();
        g = guards[branch][troveId];
        if (!g.active) revert NoGuard();
        Branch memory b = branches[branch];
        if (ITroveNFT(b.nft).ownerOf(troveId) != g.owner) revert NotTroveOwner(); // trove changed hands: guard is void
        (address m, address rcv) = IFelixBorrowerOps(b.bo).removeManagerReceiverOf(troveId);
        if (m != address(this) || rcv != address(this)) revert NotManager();
        address am = IFelixBorrowerOps(b.bo).addManagerOf(troveId);
        if (am != address(this) && am != address(0)) revert NotManager();
    }
    function _swap(address tin, address tout, uint256 amountIn, bytes memory data) private returns (uint256 out) {
        uint256 b0 = IERC20(tout).balanceOf(address(this));
        _approve(tin, ROUTER, amountIn);
        (bool ok, ) = ROUTER.call(data);
        if (!ok) revert SwapFailed();
        _approve(tin, ROUTER, 0);
        out = IERC20(tout).balanceOf(address(this)) - b0;
    }
    function _end(address to, address coll) private returns (uint256 usdc) {
        delete run_;
        delete routeIn; delete routeOut;
        usdc = IERC20(USDC).balanceOf(address(this));
        _sweep(USDC, to); _sweep(FEUSD, to); _sweep(coll, to);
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
