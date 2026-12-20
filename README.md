# KittySpout — rebuild of a Shopify store (Next.js + Liquid theme)

**Live demo: https://hydrowellbico-code.github.io/kittyspout-demo/**

![Home page](docs/home.jpg)

> Rebuilt for portfolio purposes only; the brand and its content belong to their respective owners (KittySpout, texts, photos, videos).
> This is not the official site: no purchase is possible.

## What was done

Pixel-perfect rebuild of the Shopify store **kittyspout.com** (water fountains for cats, customized Shopify theme
**Impulse 7.2**, December "Santa Paws Sale" campaign):

- **345 pages** rebuilt: home, 52 product pages (variants, "Subscribe & Save" subscriptions, Kaching Bundles
  bundle offers), 17 collections, blog and ~100 articles, content pages (FAQ, comparisons, Replo advertorials),
  legal pages, cart, search.
- **The theme's original code runs as is**: each Shopify section (`#shopify-section-…`) is served with its
  markup, CSS and scripts (sliders, product gallery, variant pickers, mega menu, cart drawer).
- **Full cart drawer**: AJAX add to cart, quantities, free gifts added automatically depending on the
  cart (`gift-sync.js`, "FREE" discount applied line by line), free-shipping bar, upsells, package
  protection, subscription prices (selling plans).
- **Shopify storefront API reproduced in the browser** (`public/portfolio-shim.js`) for static hosting:
  - AJAX Cart API (`/cart.js`, `/cart/add.js`, `/cart/change.js`, `/cart/update.js`, `/cart/clear.js`), same JSON
    format as Shopify (line keys, `discount_allocations`, `selling_plan_allocation`, `parent_line_key`), cart
    kept in `localStorage`;
  - `/products/<handle>.js` and `.json`, `/variants/<id>.js` (pre-generated payloads in `shim-data/`);
  - predictive search (`/search/suggest`, `predictive-search` section with the theme's product cards);
  - Section Rendering API (`?section_id=` / `?sections=`) built from the pages' markup.
- Working third-party widgets with captured data: Trustpilot TrustBox, Loop subscription widget, Bloggle blocks.

### Shopify Liquid theme (`shopify-theme/`)

The `shopify-theme/` folder contains the **export of the rebuild as a Shopify Online Store theme** (German
version, deployed to a demo store with Shopify CLI / Admin API):

- `layout/theme.liquid`: shared document, routing of legal pages by `request.page_type` / `request.path`
  (`{% case %}`), asset loading with the `asset_url` filter;
- **333 templates**: one alternate template per resource (`product.ks-<handle>.liquid` ×52,
  `collection.ks-<handle>.liquid` ×17, `article.ks-…` ×99, `page.ks-…` ×148, `blog`, `index`, `cart`, `search`
  with `search.terms`, `404`, `gift_card`, `password`, `customers/*` with `form.errors | default_errors`);
- shared **snippets** assembled with `{% render %}`: header and mega menu, footer, cart drawer (gift rules,
  free-shipping threshold), product page sections, article blocks;
- `assets/`: Impulse theme CSS/JS, cart scripts, `ks-shim.js` (cart and storefront API in the browser for
  the exported pages), fonts;
- `config/settings_schema.json`, `locales/de.default.json`.

A **100% German version** of the store was also built (`/de`, prices in EUR, Germany market):
complete translation in the formal "Sie" register of everything the original site leaves in English, TrustBox and popup
translated; this is the version contained in `shopify-theme/`.

## Adaptations for the GitHub Pages demo

- Next.js as a **static export** (`output: "export"`, `basePath: "/kittyspout-demo"`, `trailingSlash`): 345 pages
  pre-rendered by `generateStaticParams()`; the server routes of the local version (`proxy.ts`, route handlers
  `/api/cart`, `/api/cdn`, `/api/sections`, `/api/products`, `/api/variants`, `/api/search-suggest`, Alia backend) are
  replaced by `public/portfolio-shim.js` + the static JSON files in `src/app/shim-data/`.
- All store URLs (`/cdn/…`, `/products/…`, theme routes) are prefixed at render time
  (`src/lib/base.ts`) and in the copied CSS/JS (`scripts/postbuild.mjs`).
- **Checkout disabled** ("Checkout" buttons → message "Portfolio demo: checkout disabled"); the forms
  (newsletter, contact, SMS subscription) send nothing; no tracking script (pixels, Google Optimize, Clarity,
  Klaviyo); Alia popup ("Try your luck" game) and Octane quiz (external service) disabled; pages are `noindex`.
- Media: only the files actually used are published, videos re-encoded to 720p
  (`scripts/optimize-media.mjs`).

## Stack

Next.js 16 (App Router, static export) · React 19 · TypeScript · Shopify Liquid (Online Store, alternate
templates, snippets, `asset_url`, locales) · Shopify AJAX Cart API / Section Rendering API · vanilla JavaScript ·
Impulse 7.2 theme.

## Run locally

```bash
npm ci
# captured media (~1.6 GB) are not versioned: KS_MEDIA_DIR = folder that holds them
KS_MEDIA_DIR=/path/to/media npm run build      # next build + scripts/postbuild.mjs -> out/
FFMPEG=ffmpeg node scripts/optimize-media.mjs        # optional: re-encode videos / images
npx serve out   # serve the folder under /kittyspout-demo/
```
