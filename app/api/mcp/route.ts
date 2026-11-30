import { NextResponse } from "next/server";
import { handle, SERVER } from "@/lib/mcp";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, mcp-protocol-version, mcp-session-id, authorization", "access-control-allow-methods": "POST, GET, OPTIONS" };

/** Amphora MCP server (Streamable HTTP, stateless). POST JSON-RPC; batches allowed. */
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400, headers: CORS });
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.slice(0, 20).map(handle))).filter(Boolean);
    return out.length ? NextResponse.json(out, { headers: CORS }) : new Response(null, { status: 202, headers: CORS });
  }
  const out = await handle(body);
  return out ? NextResponse.json(out, { headers: CORS }) : new Response(null, { status: 202, headers: CORS });
}

/** No server-initiated stream: this server answers each request directly. */
export async function GET() {
  return NextResponse.json({ server: SERVER, transport: "streamable-http", note: "POST JSON-RPC 2.0 to this URL." }, { status: 405, headers: { ...CORS, allow: "POST" } });
}

export async function OPTIONS() { return new Response(null, { status: 204, headers: CORS }); }
