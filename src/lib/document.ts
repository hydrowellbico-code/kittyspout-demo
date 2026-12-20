/** Theme asset folder (local copies of the original Impulse 7.2.0 bundle, theme t/185). */
import { BASE } from "@/lib/base";

export const THEME_ASSETS = `${BASE}/cdn/shop/t/185/assets`;

/** Minimal `window.Shopify` the theme and section scripts read (routes, currency); no analytics. */
export const shopifyGlobals = `var Shopify = window.Shopify || {};
window.Shopify = Shopify;
Shopify.shop = "officialkittyfountain.myshopify.com";
Shopify.locale = "en";
Shopify.currency = {"active":"USD","rate":"1.0"};
Shopify.country = "US";
Shopify.theme = {"name":"KittySpout","id":162403156188,"schema_name":"Impulse","schema_version":"7.2.0","theme_store_id":null,"role":"main"};
Shopify.routes = Shopify.routes || {};
Shopify.routes.root = "${BASE}/";
Shopify.loadFeatures = Shopify.loadFeatures || function (features, cb) { if (cb) setTimeout(function () { cb(); }, 0); };`;
