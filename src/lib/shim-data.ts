import "server-only";
import cardsData from "@/data/cards.json";
import { prefixUrl, withBase } from "@/lib/base";
import { capturedPages } from "@/lib/sections";
import { collections, products, type Product } from "@/lib/products";
import { productJs } from "@/lib/product-js";

/**
 * Data files the browser-side storefront (public/portfolio-shim.js) reads instead of the Next.js route handlers of
 * the local version (AJAX cart, /products/<handle>.js, predictive search): pre-rendered as static JSON.
 */
const LOCAL = /^\/(?:cdn|ext|extensions|tp|geo|images|s)\//;

/** Deep copy with every local asset URL / HTML fragment pointed under the GitHub Pages prefix. */
export function localize<T>(value: T): T {
  if (typeof value === "string") {
    if (LOCAL.test(value)) return prefixUrl(value) as T;
    if (value.includes("<")) return withBase(value) as T;
    return value;
  }
  if (Array.isArray(value)) return value.map(localize) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, localize(v)])) as T;
  }
  return value;
}

const stripHtml = (html: string) =>
  html.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** Everything the cart needs per variant / product (prices in cents, like Shopify's AJAX API). */
export function cartCatalog() {
  const cents = (n: number | null) => (n == null ? null : Math.round(n * 100));
  const variants: Record<string, unknown> = {};
  const prods: Record<string, unknown> = {};
  for (const p of products) {
    const js = "variants" in p.js ? p.js : null;
    prods[p.handle] = {
      id: p.id,
      title: p.title,
      vendor: p.vendor,
      type: p.type ?? "",
      description: stripHtml(p.bodyHtml ?? "").slice(0, 400),
      options: p.options.map((o) => o.name),
      single: p.variants.length === 1 && p.variants[0]?.title === "Default Title",
      plans: js?.selling_plan_groups ?? [],
    };
    for (const v of p.variants) {
      const src = v.image ?? p.images[0]?.src ?? null;
      const img = p.images.find((i) => i.src === src) ?? p.images[0];
      variants[v.id] = {
        handle: p.handle,
        title: v.title,
        options: v.options,
        price: cents(v.price),
        compare: cents(v.compareAtPrice),
        available: v.available,
        sku: v.sku ?? "",
        shipping: v.requiresShipping,
        image: src ? { src, width: img?.width ?? 1000, height: img?.height ?? 1000 } : null,
        allocations: js?.variants.find((x) => x.id === v.id)?.selling_plan_allocations ?? [],
      };
    }
  }
  return localize({ variants, products: prods });
}

export const productPayload = (p: Product) => localize(productJs(p));

const pageTitle = (t: string) => t.replace(/\s+[–|-]\s+KittySpout\s*$/i, "").trim();

/** Predictive search index: searchable fields + the theme's own product card markup (scripts/prepare.py cards). */
export function searchIndex() {
  const cards = (cardsData as { cards: Record<string, string>; style?: string; script?: string }).cards;
  return localize({
    style: (cardsData as { style?: string }).style ?? "",
    script: (cardsData as { script?: string }).script ?? "",
    products: products
      .filter((p) => !p.hidden && cards[p.handle])
      .map((p) => ({
        handle: p.handle,
        fields: [p.title, p.type, p.vendor, ...p.variants.map((v) => v.title), ...p.tags].join(" "),
        card: cards[p.handle],
      })),
    collections: collections.filter((c) => c.handle !== "all").map((c) => ({ handle: c.handle, title: c.title })),
    pages: Object.entries(capturedPages)
      .filter(([k]) => k.startsWith("pages__"))
      .map(([k, p]) => ({ path: `/${k.replace("__", "/")}`, title: pageTitle(p.title) })),
  });
}
