/**
 * GitHub Pages serves the demo under /kittyspout-demo/: every root-relative URL of the captured markup
 * (/cdn/..., /products/..., theme routes) gets that prefix at build time. The same rules are applied to the
 * public text assets (CSS / JS) by scripts/postbuild.mjs.
 */
export const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "/kittyspout-demo";
export const REPO_URL = "https://github.com/hydrowellbico-code/kittyspout-demo";
export const PORTFOLIO_URL = "https://hydrowellbico-code.github.io/";
/** The DoggySpout link of the header menu points at the DoggySpout reproduction (another portfolio project). */
export const DOGGYSPOUT_URL = "https://hydrowellbico-code.github.io/doggyspout-demo/";

const B = BASE.replace(/^\//, "");
const DIRS = "cdn|ext|extensions|tp|geo|alia-files|images|s";
const notPrefixed = `(?!\\/)(?!${B}(?:[\\/"'?#]|$))`;

const ATTR = new RegExp(
  `(\\s(?:src|href|action|poster|srcset|imagesrcset|data-[\\w-]+|xlink:href)\\s*=\\s*)(["'])\\/${notPrefixed}`,
  "gi",
);
const SRCSET_ATTR = /(\s(?:srcset|data-srcset|imagesrcset)\s*=\s*)(["'])([^"']*)\2/gi;
const REFRESH = /(content=["']\d+;\s*url=)\/(?!\/)/gi;
const CSS_URL = new RegExp(`url\\((\\s*(?:['"]|&quot;|&#39;)?)\\/${notPrefixed}`, "g");
const QUOTED_DIR = new RegExp(`(["'\`])\\/(${DIRS})\\/`, "g");
const ESCAPED_DIR = new RegExp(`(["'])\\\\\\/(${DIRS})\\\\\\/`, "g");
/** CSS attribute selectors in inline scripts / styles (`form[action="/cart/add"]`, `a[href="/checkout"]`). */
const ATTR_SELECTOR = new RegExp(`\\[(href|action|src)(\\^?)=(\\\\?["'])\\/${notPrefixed}`, "g");

export function withBase(html: string): string {
  return html
    .replace(ATTR, `$1$2${BASE}/`)
    .replace(SRCSET_ATTR, (_all, open: string, q: string, value: string) => {
      const fixed = value.replace(new RegExp(`(^|,\\s*)\\/${notPrefixed}`, "g"), `$1${BASE}/`);
      return `${open}${q}${fixed}${q}`;
    })
    .replace(REFRESH, `$1${BASE}/`)
    .replace(CSS_URL, `url($1${BASE}/`)
    .replace(QUOTED_DIR, `$1${BASE}/$2/`)
    .replace(ESCAPED_DIR, `$1\\/${B}\\/$2\\/`)
    .replace(ATTR_SELECTOR, `[$1$2=$3${BASE}/`)
    .replace(/href="http:\/\/localhost:3920\/?"/g, `href="${DOGGYSPOUT_URL}"`);
}

/** Root-relative URL -> URL under the GitHub Pages prefix (data payloads built by the shim-data routes). */
export const prefixUrl = (url: string | null | undefined) =>
  url && url.startsWith("/") && !url.startsWith("//") && !url.startsWith(`${BASE}/`) ? `${BASE}${url}` : url ?? null;

/**
 * Captured markup -> what the demo serves: tracking / third-party data collection removed (Google Optimize,
 * order-tracking widget, Octane quiz, Alia popup backend), theme routes under the prefix.
 */
export function sanitize(html: string): string {
  return html
    .replace(/<script[^>]*src="https?:\/\/(?:www\.googleoptimize\.com|trackshore\.com|app\.octaneai\.com)[^"]*"[^>]*>\s*<\/script>/gi, "")
    .replace(/<script>\s*console\.log\("\[Alia app extension\][\s\S]*?<\/script>/g, "")
    .replace(/(routes\s*=\s*\{)([^}]*)\}/g, (_all, open: string, body: string) => `${open}${body.replace(/:\s*"\//g, `: "${BASE}/`)}}`);
}
