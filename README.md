# KittySpout — reproduction d'une boutique Shopify (Next.js + thème Liquid)

**Démo en ligne : https://hydrowellbico-code.github.io/kittyspout-demo/**

![Page d'accueil](docs/home.jpg)

> Reproduction réalisée à des fins de portfolio ; la marque KittySpout et les contenus (textes, photos, vidéos)
> appartiennent à leurs propriétaires. Ce n'est pas le site officiel : aucun achat n'est possible.

## Ce qui a été fait

Reproduction pixel-perfect de la boutique Shopify **kittyspout.com** (fontaines à eau pour chats, thème Shopify
**Impulse 7.2** personnalisé, campagne « Santa Paws Sale » de décembre) :

- **345 pages** reproduites : accueil, 52 fiches produit (variantes, abonnements « Subscribe & Save », offres groupées
  Kaching Bundles), 17 collections, blog et ~100 articles, pages de contenu (FAQ, comparatifs, advertoriaux Replo),
  pages légales, panier, recherche.
- **Le code d'origine du thème tourne tel quel** : chaque section Shopify (`#shopify-section-…`) est servie avec son
  balisage, son CSS et ses scripts (sliders, galerie produit, sélecteurs de variantes, mega-menu, tiroir panier).
- **Tiroir panier complet** : ajout au panier en AJAX, quantités, cadeaux gratuits ajoutés automatiquement selon le
  panier (`gift-sync.js`, remise « FREE » appliquée ligne par ligne), barre de livraison offerte, upsells, protection
  colis, prix d'abonnement (selling plans).
- **API storefront Shopify reproduite côté navigateur** (`public/portfolio-shim.js`) pour l'hébergement statique :
  - AJAX Cart API (`/cart.js`, `/cart/add.js`, `/cart/change.js`, `/cart/update.js`, `/cart/clear.js`), même format
    JSON que Shopify (clés de ligne, `discount_allocations`, `selling_plan_allocation`, `parent_line_key`), panier
    conservé dans `localStorage` ;
  - `/products/<handle>.js` et `.json`, `/variants/<id>.js` (payloads pré-générés dans `shim-data/`) ;
  - recherche prédictive (`/search/suggest`, section `predictive-search` avec les cartes produit du thème) ;
  - Section Rendering API (`?section_id=` / `?sections=`) à partir du balisage des pages.
- Widgets tiers fonctionnels avec données capturées : TrustBox Trustpilot, widget d'abonnement Loop, blocs Bloggle.

### Thème Shopify Liquid (`shopify-theme/`)

Le dossier `shopify-theme/` contient l'**export de la reproduction en thème Shopify Online Store** (version
allemande, déployée sur une boutique de démonstration avec Shopify CLI / Admin API) :

- `layout/theme.liquid` : document commun, routage des pages légales par `request.page_type` / `request.path`
  (`{% case %}`), chargement des assets avec le filtre `asset_url` ;
- **333 templates** : un template alternatif par ressource (`product.ks-<handle>.liquid` ×52,
  `collection.ks-<handle>.liquid` ×17, `article.ks-…` ×99, `page.ks-…` ×148, `blog`, `index`, `cart`, `search`
  avec `search.terms`, `404`, `gift_card`, `password`, `customers/*` avec `form.errors | default_errors`) ;
- **snippets** partagés assemblés avec `{% render %}` : en-tête et mega-menu, pied de page, tiroir panier (règles
  cadeaux, seuil de livraison offerte), sections de fiche produit, blocs d'articles ;
- `assets/` : CSS/JS du thème Impulse, scripts du panier, `ks-shim.js` (panier et API storefront côté navigateur pour
  les pages exportées), polices ;
- `config/settings_schema.json`, `locales/de.default.json`.

Une **version 100 % allemande** de la boutique a aussi été réalisée (`/de`, prix en EUR, marché Allemagne) :
traduction complète en vouvoiement (« Sie ») de tout ce que le site d'origine laisse en anglais, TrustBox et popup
traduits ; c'est cette version que contient `shopify-theme/`.

## Adaptations pour la démo GitHub Pages

- Next.js en **export statique** (`output: "export"`, `basePath: "/kittyspout-demo"`, `trailingSlash`) : 345 pages
  pré-rendues par `generateStaticParams()` ; les routes serveur de la version locale (`proxy.ts`, route handlers
  `/api/cart`, `/api/cdn`, `/api/sections`, `/api/products`, `/api/variants`, `/api/search-suggest`, backend Alia) sont
  remplacées par `public/portfolio-shim.js` + les JSON statiques de `src/app/shim-data/`.
- Toutes les URL de la boutique (`/cdn/…`, `/products/…`, routes du thème) sont préfixées au rendu
  (`src/lib/base.ts`) et dans les CSS/JS copiés (`scripts/postbuild.mjs`).
- **Paiement désactivé** (boutons « Checkout » → message « Démo portfolio : paiement désactivé ») ; les formulaires
  (newsletter, contact, abonnement SMS) n'envoient rien ; aucun script de tracking (pixels, Google Optimize, Clarity,
  Klaviyo) ; popup Alia (jeu « Try your luck ») et quiz Octane (service externe) désactivés ; pages en `noindex`.
- Médias : seuls les fichiers réellement utilisés sont publiés, vidéos réencodées en 720p
  (`scripts/optimize-media.mjs`).

## Stack

Next.js 16 (App Router, export statique) · React 19 · TypeScript · Shopify Liquid (Online Store, templates
alternatifs, snippets, `asset_url`, locales) · Shopify AJAX Cart API / Section Rendering API · JavaScript vanilla ·
thème Impulse 7.2.

## Lancer en local

```bash
npm ci
# les médias capturés (~1,6 Go) ne sont pas versionnés : KS_MEDIA_DIR = dossier qui les contient
KS_MEDIA_DIR=/chemin/vers/medias npm run build      # next build + scripts/postbuild.mjs -> out/
FFMPEG=ffmpeg node scripts/optimize-media.mjs        # optionnel : réencodage des vidéos / images
npx serve out   # servir le dossier sous /kittyspout-demo/
```
