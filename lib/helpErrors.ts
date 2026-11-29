/** Maps a wallet / RPC / contract error message to the help-center entry that explains it. */
const RULES: [RegExp, string][] = [
  [/rejected|denied|user cancel/i, ""],
  [/simulation says/i, "err-simulation"],
  [/insufficient funds|gas required exceeds|intrinsic gas|out of gas|fee cap/i, "err-gas"],
  [/slippage|toolittleout|return amount|insufficient[_ ]output|min.?out|price impact/i, "err-slippage"],
  [/health|insufficient collateral|ltv|undercollateral|\b35\b|collateral cannot cover/i, "err-health"],
  [/cap|vault is full|maxdeposit|room left|exceeds max|\b51\b|\b50\b/i, "err-cap"],
  [/allowance|transfer amount exceeds|erc20|insufficient balance|transfer_from_failed|stf/i, "err-balance"],
  [/nonce|replacement|already known|underpriced/i, "err-nonce"],
  [/unauthorized|not authorized|authorization/i, "err-auth"],
  [/chain|network|switch/i, "err-network"],
  [/timeout|timed out|fetch failed|rate limit|429|503|http request failed/i, "err-rpc"],
  [/reverted|execution reverted/i, "err-reverted"]
];

export function helpAnchor(message: string): string | null {
  for (const [re, a] of RULES) if (re.test(message)) return a || null;
  return "failed";
}
