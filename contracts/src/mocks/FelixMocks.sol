// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {LatestTroveData} from "../AmphoraFelixGuard.sol";

interface IMintable { function mint(address to, uint256 amt) external; }

/// @dev One-branch Felix stand-in: BorrowerOperations + TroveManager + TroveNFT + price feed in one contract. Repaid
/// feUSD is pulled from the caller (Felix burns it); collateral leaving a trove goes to the remove manager's receiver.
contract MockFelix {
    struct T { address owner; uint256 debt; uint256 coll; uint8 status; address add; address rm; address rcv; }
    mapping(uint256 => T) public t;
    IERC20 public immutable coll;
    IERC20 public immutable feusd;
    uint256 public price = 30e18;
    uint256 public constant MCR = 1.1e18;
    uint256 public constant MIN_DEBT = 1000e18;
    constructor(IERC20 c, IERC20 f) { coll = c; feusd = f; }

    function open(uint256 id, address owner, uint256 c, uint256 d) external { require(coll.transferFrom(msg.sender, address(this), c)); t[id] = T(owner, d, c, 1, owner, owner, owner); }
    function setPrice(uint256 p) external { price = p; }
    /// @dev Liquity V2 openTrove: collateral from the caller, feUSD minted to the caller, trove id keccak(owner, index).
    function openTrove(address owner, uint256 idx, uint256 c, uint256 bold, uint256, uint256, uint256 rate, uint256, address add, address rm, address rcv) external returns (uint256 id) {
        require(rate >= 5e15, "InterestRateTooLow");
        require(bold >= MIN_DEBT, "DebtBelowMin");
        require((c * price) / bold >= MCR, "ICRBelowMCR");
        id = uint256(keccak256(abi.encode(owner, idx)));
        require(t[id].status == 0, "TroveExists");
        require(coll.transferFrom(msg.sender, address(this), c));
        t[id] = T(owner, bold, c, 1, add, rm, rcv);
        IMintable(address(feusd)).mint(msg.sender, bold);
    }
    function fetchPrice() external view returns (uint256, bool) { return (price, false); }
    function ownerOf(uint256 id) external view returns (address) { require(t[id].owner != address(0), "ERC721: invalid token ID"); return t[id].owner; }
    function transferOwnership(uint256 id, address to) external { require(msg.sender == t[id].owner); t[id].owner = to; }
    function setAddManager(uint256 id, address m) external { require(msg.sender == t[id].owner); t[id].add = m; }
    function setRemoveManagerWithReceiver(uint256 id, address m, address r) external { require(msg.sender == t[id].owner); t[id].rm = m; t[id].rcv = r; }
    function addManagerOf(uint256 id) external view returns (address) { return t[id].add; }
    function removeManagerReceiverOf(uint256 id) external view returns (address, address) { return (t[id].rm, t[id].rcv); }
    function getLatestTroveData(uint256 id) external view returns (LatestTroveData memory d) {
        d.entireDebt = t[id].debt; d.entireColl = t[id].coll; d.recordedDebt = t[id].debt; d.annualInterestRate = 5e16;
    }
    function adjustTrove(uint256 id, uint256 cOut, bool isCollIncrease, uint256 dDown, bool isDebtIncrease, uint256) external {
        T storage x = t[id];
        require(!isCollIncrease && !isDebtIncrease, "mock: decrease only");
        require(msg.sender == x.owner || (msg.sender == x.add && msg.sender == x.rm), "NotOwnerNorManager");
        require(x.debt - dDown >= MIN_DEBT, "DebtBelowMin");
        require(feusd.transferFrom(msg.sender, address(this), dDown), "repay");
        x.debt -= dDown; x.coll -= cOut;
        require(((x.coll * price) / x.debt) >= MCR, "ICRBelowMCR");
        require(coll.transfer(msg.sender == x.owner ? x.owner : x.rcv, cOut));
    }
    function closeTrove(uint256 id) external {
        T storage x = t[id];
        require(msg.sender == x.owner || msg.sender == x.rm, "NotOwnerNorRemoveManager");
        require(feusd.transferFrom(msg.sender, address(this), x.debt), "repay all");
        uint256 c = x.coll;
        x.debt = 0; x.coll = 0; x.status = 2;
        require(coll.transfer(msg.sender == x.owner ? x.owner : x.rcv, c));
    }
}
