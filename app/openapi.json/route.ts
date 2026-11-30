import { openApi } from "@/lib/openapi";

export const dynamic = "force-static";

/** OpenAPI 3.1 spec for the public API. Open to any origin so tools and agents can load it. */
export function GET() {
  return Response.json(openApi(), { headers: { "access-control-allow-origin": "*", "cache-control": "public, max-age=3600" } });
}
