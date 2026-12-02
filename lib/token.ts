import { createPublicClient, http, parseAbi, type Address } from "viem";
import { elysium } from "./chains";

/**
 * The Amphora token. Everything about it stays hidden (the /token page and /api/points answer 404, and nothing links
 * to them) until NEXT_PUBLIC_TOKEN_ADDRESS is set after the launch on Montra. Name, symbol and supply are read from
 * the contract itself, so the page never shows anything that was not deployed.
 */
export const TOKEN = (process.env.NEXT_PUBLIC_TOKEN_ADDRESS || "") as Address | "";
export const TOKEN_TRADE_URL = process.env.NEXT_PUBLIC_TOKEN_TRADE_URL || "";
export const STAKING = (process.env.NEXT_PUBLIC_STAKING || "") as Address | "";
export const tokenLive = () => !!TOKEN;

const erc20 = parseAbi(["function name() view returns (string)", "function symbol() view returns (string)", "function decimals() view returns (uint8)", "function totalSupply() view returns (uint256)"]);
export async function tokenInfo() {
  if (!TOKEN) return null;
  const ely = createPublicClient({ chain: elysium, transport: http(process.env.ELYSIUM_RPC || undefined) });
  const [name, symbol, decimals, supply] = await Promise.all(["name", "symbol", "decimals", "totalSupply"].map((f) => ely.readContract({ address: TOKEN as Address, abi: erc20, functionName: f as "name" }).catch(() => null)));
  return { address: TOKEN, name: (name as string) ?? "Amphora", symbol: (symbol as string) ?? "", decimals: Number(decimals ?? 18), supply: supply != null ? Number(supply as unknown as bigint) / 10 ** Number(decimals ?? 18) : null };
}
