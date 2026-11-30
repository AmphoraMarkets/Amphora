import sys
# usage: addPage.py <path> <label> <api-name or ->
path, label, api = sys.argv[1], sys.argv[2], sys.argv[3]
p='app/page.tsx'; s=open(p).read()
anchor='<Link href="/bad-debt" style={{ color: "var(--ink-2)", textDecoration: "none" }}>Bad debt</Link>'
s=s.replace(anchor, anchor+f'<Link href="{path}" style={{{{ color: "var(--ink-2)", textDecoration: "none" }}}}>{label}</Link>',1)
open(p,'w').write(s)
p='app/sitemap.ts'; s=open(p).read()
s=s.replace('    { url: `${SITE}/bad-debt`,', '    { url: `${SITE}'+path+'`, lastModified: now, changeFrequency: "daily", priority: 0.5 },\n    { url: `${SITE}/bad-debt`,',1)
open(p,'w').write(s)
if api!='-':
  p='next.config.mjs'; s=open(p).read()
  s=s.replace('      { source: "/api/v1/bad-debt", destination: "/api/bad-debt" },','      { source: "/api/v1/bad-debt", destination: "/api/bad-debt" },\n      { source: "/api/v1/'+api+'", destination: "/api/'+api+'" },',1)
  open(p,'w').write(s)
