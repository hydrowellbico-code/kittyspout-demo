/**
 * After `next build` (output: "export"), turns out/ into the GitHub Pages site:
 *
 * 1. Plain static HTML: the pages are captured Shopify markup rendered by one server component; nothing on them is
 *    a React client component, so the Next.js runtime and its RSC payload (which repeats the whole page markup) are
 *    removed. The theme's own scripts run as on the original store.
 * 2. Media: the captured store files (KS_MEDIA_DIR, ~1.6 GB, not versioned) are copied only when a page, a data file
 *    or another copied CSS / JS file references them. Text assets get the /kittyspout-demo prefix. Shopify CDN size
 *    variants that were not captured (name_160x160.png) are written from the original file.
 * 3. GitHub Pages extras: robots.txt (Disallow), .nojekyll, 404.html, checkout page (payment disabled).
 *
 * Usage: KS_MEDIA_DIR=<captured public/ folder> node scripts/postbuild.mjs
 */
import fs from "node:fs";
import path from "node:path";

const BASE = "/kittyspout-demo";
const B = BASE.slice(1);
const OUT = path.resolve("out");
const MEDIA = path.resolve(process.env.KS_MEDIA_DIR ?? "media");
const DIRS = ["cdn", "ext", "extensions", "tp", "geo", "alia-files", "images", "s"];
const DIR_RE = DIRS.join("|");
const TEXT = new Set([".css", ".js", ".json", ".html", ".htm", ".txt", ".svg"]);

if (!fs.existsSync(MEDIA)) {
  console.error(`KS_MEDIA_DIR not found: ${MEDIA}`);
  process.exit(1);
}

const walk = (dir, out = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

/* ------------------------------------------------------------------ 1. static HTML */

for (const f of walk(OUT)) {
  const rel = path.relative(OUT, f).split(path.sep).join("/");
  // RSC payloads (only used by client-side navigation, which these pages never do)
  if (rel.endsWith(".txt") && (rel.includes("__next") || /(^|\/)index\.txt$/.test(rel))) fs.rmSync(f);
}
const rmEmptyNextDirs = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue;
    const p = path.join(dir, e.name);
    rmEmptyNextDirs(p);
    if (fs.readdirSync(p).length === 0) fs.rmdirSync(p);
  }
};
rmEmptyNextDirs(OUT);

let htmlCount = 0;
for (const f of walk(OUT).filter((f) => f.endsWith(".html"))) {
  let t = fs.readFileSync(f, "utf8");
  t = t
    .replace(/<script>\(self\.__next_f=self\.__next_f\|\|\[\]\)\.push\([\s\S]*?<\/script>/g, "")
    .replace(/<script>self\.__next_f\.push\([\s\S]*?<\/script>/g, "")
    .replace(new RegExp(`<script src="${BASE}/_next/static/chunks/[^"]*"[^>]*></script>`, "g"), "")
    .replace(new RegExp(`<link rel="preload" as="script"[^>]*href="${BASE}/_next/static/chunks/[^"]*"/>`, "g"), "");
  fs.writeFileSync(f, t);
  htmlCount++;
}
// Next.js JS chunks are no longer referenced (its CSS is)
for (const f of walk(path.join(OUT, "_next"))) if (f.endsWith(".js")) fs.rmSync(f);
rmEmptyNextDirs(OUT);
console.log(`static HTML: ${htmlCount} pages`);

/* ------------------------------------------------------------------ 2. media */

const notPrefixed = `(?!\\/)(?!${B}(?:[\\/"'?#]|$))`;
function rewriteText(text, ext) {
  let t = text;
  // source maps are not published
  t = t.replace(/\n?\/[/*]# sourceMappingURL=[^\n]*?(\*\/)?(?=\n|$)/g, "");
  if (ext === ".css" || ext === ".html" || ext === ".svg") {
    t = t.replace(new RegExp(`url\\((\\s*['"]?)\\/${notPrefixed}`, "g"), `url($1${BASE}/`);
  }
  if (ext === ".html") {
    t = t.replace(
      new RegExp(`(\\s(?:src|href|action|poster|data-[\\w-]+)\\s*=\\s*)(["'])\\/${notPrefixed}`, "gi"),
      `$1$2${BASE}/`,
    );
  }
  if (ext === ".js" || ext === ".json" || ext === ".html") {
    t = t
      .replace(new RegExp(`(["'\`])\\/(${DIR_RE})\\/`, "g"), `$1${BASE}/$2/`)
      .replace(new RegExp(`(["'])\\\\\\/(${DIR_RE})\\\\\\/`, "g"), `$1\\/${B}\\/$2\\/`)
      // Trustpilot TrustBox: widget root = location.origin + "/tp"
      .replace(new RegExp(`\\[(href|action|src)(\\^?)=(\\\\?["'])\\/${notPrefixed}`, "g"), `[$1$2=$3${BASE}/`)
      .replace(/location\.origin\+"\/tp"/g, `location.origin+"${BASE}/tp"`)
      // theme scripts send checkout to /checkout: the demo's checkout page says payment is disabled
      .replace(/(["'`])\/checkout/g, `$1${BASE}/checkout`)
      .replace(/(["'])\/cart(["'?])/g, `$1${BASE}/cart$2`);
  }
  return t;
}

const SIZE = /_(?:\d+x\d*|x\d+|pico|icon|thumb|small|compact|medium|large|grande|original|master)(?:_crop_(?:top|center|bottom|left|right))?(?:@\dx)?(?=\.[a-z0-9]+$)/i;
const REF = new RegExp(`${BASE}/((?:${DIR_RE})/[^"'\\s()<>,\\\\?#\`]+)`, "g");

const done = new Set();
const missing = new Set();
const queue = [];
let copied = 0;

function scan(text) {
  const t = text.replace(/\\\//g, "/").replace(/&amp;/g, "&");
  for (const m of t.matchAll(REF)) queue.push(m[1]);
}

function sourceFor(rel) {
  const direct = path.join(MEDIA, rel);
  if (fs.existsSync(direct) && fs.statSync(direct).isFile()) return direct;
  const stripped = rel.replace(SIZE, "");
  for (const c of [stripped, stripped.replace(/\.webp$/i, ".png")]) {
    if (c === rel) continue;
    const p = path.join(MEDIA, c);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return null;
}

function copyOne(relRaw) {
  let rel = relRaw;
  try {
    rel = decodeURIComponent(relRaw);
  } catch {
    /* keep raw */
  }
  rel = rel.replace(/\/+$/, "");
  if (done.has(rel) || rel.includes("..")) return;
  done.add(rel);
  if (rel.endsWith(".map")) return;
  const src = sourceFor(rel);
  if (!src) {
    missing.add(rel);
    return;
  }
  const dest = path.join(OUT, rel);
  if (fs.existsSync(dest)) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const ext = path.extname(rel).toLowerCase();
  if (TEXT.has(ext)) {
    const text = rewriteText(fs.readFileSync(src, "utf8"), ext);
    fs.writeFileSync(dest, text);
    scan(text);
  } else {
    // hard link: no extra disk space (never modified in place: the re-encoders write a new file)
    try {
      fs.linkSync(src, dest);
    } catch {
      fs.copyFileSync(src, dest);
    }
  }
  copied++;
}

// files theme / app scripts load at runtime by building their URL
const ALWAYS = ["tp", "geo", "cdn/shopifycloud", "cdn/fonts", "extensions", "cdn/shop/t/185/assets", "cdn/shop/t/185/compiled_assets", "images", "alia-files"];
for (const dir of ALWAYS) {
  const abs = path.join(MEDIA, dir);
  if (!fs.existsSync(abs)) continue;
  for (const f of walk(abs)) {
    const rel = path.relative(MEDIA, f).split(path.sep).join("/");
    // theme assets: text files always; images / videos only when referenced
    if (dir === "cdn/shop/t/185/assets" && !TEXT.has(path.extname(f).toLowerCase()) && !/\.(woff2?|ttf|otf)$/i.test(f)) continue;
    queue.push(rel);
  }
}
for (const f of walk(OUT)) {
  if (/\.(html|json)$/.test(f)) scan(fs.readFileSync(f, "utf8"));
}
while (queue.length) copyOne(queue.shift());
console.log(`media copied: ${copied}, unresolved references: ${missing.size}`);
if (missing.size) fs.writeFileSync(path.resolve("postbuild-missing.log"), [...missing].sort().join("\n"));

/* ------------------------------------------------------------------ 3. GitHub Pages extras */

fs.writeFileSync(path.join(OUT, ".nojekyll"), "");
fs.writeFileSync(path.join(OUT, "robots.txt"), "User-agent: *\nDisallow: /\n");
const notFound = path.join(OUT, "404-test-page", "index.html");
if (fs.existsSync(notFound)) fs.copyFileSync(notFound, path.join(OUT, "404.html"));
fs.mkdirSync(path.join(OUT, "checkout"), { recursive: true });
fs.writeFileSync(
  path.join(OUT, "checkout", "index.html"),
  `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>Paiement désactivé — démo portfolio</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif;background:#f7f4ef;color:#111;text-align:center;padding:24px}a{color:inherit}</style></head>
<body><main><h1 style="font-size:22px">Démo portfolio : paiement désactivé</h1><p>Cette boutique est une reproduction réalisée pour mon portfolio — ce n'est pas le site officiel de la marque. Aucun achat possible.</p>
<p><a href="${BASE}/">← Retour à la boutique</a> · <a href="https://github.com/hydrowellbico-code/kittyspout-demo">Voir le code</a></p></main></body></html>\n`,
);

// store URL redirect of the live shop (Shopify admin): the old handle points at the 2.2L fountain
fs.mkdirSync(path.join(OUT, "products", "stainless"), { recursive: true });
fs.writeFileSync(
  path.join(OUT, "products", "stainless", "index.html"),
  `<!DOCTYPE html><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><meta http-equiv="refresh" content="0;url=${BASE}/products/2-2l-fountain/"><link rel="canonical" href="${BASE}/products/2-2l-fountain/">\n`,
);

let total = 0;
const big = [];
for (const f of walk(OUT)) {
  const s = fs.statSync(f).size;
  total += s;
  if (s > 50 * 1024 * 1024) big.push(`${(s / 1048576).toFixed(1)} MB  ${path.relative(OUT, f)}`);
}
console.log(`out/: ${(total / 1048576).toFixed(1)} MB`);
if (big.length) console.log("files > 50 MB:\n" + big.join("\n"));
