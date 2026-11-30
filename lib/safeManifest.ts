/** Safe App manifest: Safe{Wallet} reads `<app url>/manifest.json` when the app is added as a custom Safe App. */
export function safeManifest(req: Request) {
  const origin = new URL(req.url).origin;
  return Response.json(
    { name: "Amphora", description: "Depth-aware credit and yield on HyperEVM: borrow, lend, swap debt and move loans from a Safe.", iconPath: `${origin}/icons/icon-192.png`, providedBy: { name: "Amphora", url: origin } },
    { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=3600" } }
  );
}
