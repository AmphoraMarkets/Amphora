import { safeManifest } from "@/lib/safeManifest";

export function GET(req: Request) { return safeManifest(req); }
