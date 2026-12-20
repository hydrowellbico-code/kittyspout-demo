/*
 * ks-shim.js: the Next.js clone's server logic, in the browser (Shopify export).
 *
 * The pages are the clone's exact HTML; their scripts call the same endpoints as on the Next server.
 * This file answers them like src/proxy.ts + the route handlers did:
 *   /cart.js, /cart/{add,change,update,clear}.js, POST /cart   -> cookie cart (src/lib/cart.ts)
 *   /products/<handle>.js|json, /variants/<id>.js              -> captured product payloads (src/lib/product-js.ts)
 *   /search/suggest[.json]                                     -> predictive search (src/lib/render/search.ts)
 *   any URL with ?section_id= / ?sections=                     -> Section Rendering fallback (registry.ts)
 *   Alia backend paths (/alia/…, /launcher/…, /user/…)         -> captured responses (src/app/alia)
 *   /checkout                                                  -> the store's checkout (cart permalink, KS_checkout)
 * and maps the clone's local asset paths (/cdn/…, /ext/…, /tp/…) to their Shopify copies.
 * Must run first in <head> (before the theme and app scripts).
 */
(function () {
  "use strict";
  var ASSETS = window.KS_ASSETS || "/";
  var origFetch = window.fetch.bind(window);
  var OrigXHR = window.XMLHttpRequest;
  var origOpen = OrigXHR.prototype.open;
  var origSend = OrigXHR.prototype.send;
  var origSetHeader = OrigXHR.prototype.setRequestHeader;

  // ------------------------------------------------------------------ data (theme assets, loaded on demand)
  var cache = {};
  function data(name) {
    if (cache[name] !== undefined) return cache[name];
    var x = new OrigXHR();
    origOpen.call(x, "GET", ASSETS + name, false);
    origSend.call(x);
    var text = x.status >= 200 && x.status < 300 ? x.responseText : "null";
    text = text.split("__KSA__").join(ASSETS);
    cache[name] = JSON.parse(text);
    return cache[name];
  }

  // ------------------------------------------------------------------ asset paths
  var LOCAL = /^\/(?:cdn|ext|alia-files|tp|geo|s|images|extensions)\//;
  function resolveAsset(path, query) {
    var m = data("ks-manifest.json") || {};
    var hit = m[path];
    if (hit === undefined) {
      try { hit = m[decodeURIComponent(path)]; } catch (e) {}
    }
    if (hit === undefined) return null;
    var url = hit.charAt(0) === "@" ? ASSETS + hit.slice(1) : hit;
    if (query) url += (url.indexOf("?") >= 0 ? "&" : "?") + query.slice(1);
    return url;
  }
  /** Any URL the page uses -> the URL to really load (null = unchanged). */
  function mapUrl(raw) {
    if (typeof raw !== "string" || !raw) return null;
    var u;
    try { u = new URL(raw, location.href); } catch (e) { return null; }
    if (u.origin !== location.origin) return null;
    var p = u.pathname;
    if (p.indexOf("/alia/public/") === 0 && /\.js$/.test(p)) {
      var f = p.indexOf("/alia/public/launcher/") === 0 ? "launcher.js" : p.slice("/alia/public/".length);
      return /^[a-z-]+\.js$/.test(f) ? ASSETS + "alia-" + f + u.search : null;
    }
    if (LOCAL.test(p) && p.indexOf("/cdn/shop/t/") !== 0 || /^\/cdn\/shop\/t\/185\//.test(p)) return resolveAsset(p, u.search);
    return null;
  }
  KS_patchUrlProps();

  // ------------------------------------------------------------------ helpers
  function md5ish(s) {
    // stable 32-hex digest (line keys only need to be stable and unique per line)
    var h = [0x811c9dc5, 0x01000193, 0x9e3779b9, 0x85ebca6b], out = "";
    for (var k = 0; k < 4; k++) {
      var x = h[k];
      for (var i = 0; i < s.length; i++) { x ^= s.charCodeAt(i) + k; x = Math.imul(x, 16777619) >>> 0; }
      out += ("00000000" + x.toString(16)).slice(-8);
    }
    return out;
  }
  function rnd(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return a; }
  function hex(n) { return Array.prototype.map.call(rnd(n), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }
  function b64url(n) { return btoa(String.fromCharCode.apply(null, rnd(n))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function int(v, fb) { var n = parseInt(String(v), 10); return isFinite(n) ? n : fb; }
  function list(v) { return Array.isArray(v) ? v : v && typeof v === "object" ? Object.keys(v).map(function (k) { return v[k]; }) : []; }
  function strings(v) {
    var o = {};
    if (v && typeof v === "object") Object.keys(v).forEach(function (k) { o[k] = String(v[k]); });
    return o;
  }
  function assign(t) { for (var i = 1; i < arguments.length; i++) { var s = arguments[i]; if (s) for (var k in s) if (Object.prototype.hasOwnProperty.call(s, k)) t[k] = s[k]; } return t; }

  // ------------------------------------------------------------------ catalog (src/lib/products.ts)
  var byVariant = null;
  function products() { return data("ks-catalog.json") || []; }
  function collections() { return data("ks-collections.json") || []; }
  function findVariant(id) {
    if (!byVariant) {
      byVariant = {};
      products().forEach(function (p) { p.variants.forEach(function (v) { byVariant[v.id] = { product: p, variant: v }; }); });
    }
    return byVariant[id] || null;
  }
  function getProduct(handle) { return products().filter(function (p) { return p.handle === handle; })[0]; }

  // ------------------------------------------------------------------ cart (src/lib/cart.ts)
  var CART_COOKIE = "ks_cart";
  var GIFT_DISCOUNT_TITLE = "GRATIS";
  var cents = function (d) { return Math.round(d * 100); };
  var newToken = function () { return "hWN" + b64url(12) + "?key=" + hex(16); };
  var uid = function () { return hex(6); };
  function emptyCart() { return { token: newToken(), note: "", attributes: {}, lines: [] }; }
  function readCookie() {
    var c = document.cookie.split(/;\s*/).filter(function (x) { return x.indexOf(CART_COOKIE + "=") === 0; })[0];
    return c ? c.slice(CART_COOKIE.length + 1) : null;
  }
  function parseCart(raw) {
    if (!raw) return emptyCart();
    try {
      var value = raw;
      for (var i = 0; i < 2 && value.charAt(0) !== "{"; i++) value = decodeURIComponent(value);
      var d = JSON.parse(value);
      var lines = Array.isArray(d.lines) ? d.lines.filter(function (l) { return l && typeof l.variantId === "number" && l.qty > 0 && findVariant(l.variantId); }) : [];
      return {
        token: typeof d.token === "string" ? d.token : newToken(),
        note: typeof d.note === "string" ? d.note : "",
        attributes: d.attributes && typeof d.attributes === "object" ? d.attributes : {},
        lines: lines.map(function (l) { return assign({}, l, { uid: l.uid || uid(), properties: l.properties || {} }); }),
      };
    } catch (e) { return emptyCart(); }
  }
  function saveCart(cart) {
    document.cookie = CART_COOKIE + "=" + encodeURIComponent(JSON.stringify(cart)) + "; path=/; max-age=" + 60 * 60 * 24 * 14 + "; samesite=lax";
  }
  var lineKey = function (l) { return l.variantId + ":" + md5ish(l.uid); };
  function sameLine(a, variantId, props, plan) {
    return a.variantId === variantId && JSON.stringify(a.properties) === JSON.stringify(props) && (a.sellingPlan || 0) === (plan || 0);
  }
  function addLine(cart, variantId, qty, props, plan, parentKey) {
    props = props || {};
    var ex = cart.lines.filter(function (l) { return sameLine(l, variantId, props, plan); })[0];
    if (ex) { ex.qty += qty; return ex; }
    var line = { uid: uid(), variantId: variantId, qty: qty, properties: props };
    if (plan) line.sellingPlan = plan;
    if (parentKey) line.parentKey = parentKey;
    // Shopify lists a nested line (gift with parent_line_key) right under its parent and its earlier children;
    // any other new line goes to the top (src/lib/cart.ts)
    var at = -1;
    if (parentKey) {
      cart.lines.forEach(function (l, i) { if (lineKey(l) === parentKey || l.parentKey === parentKey) at = i; });
    }
    if (at >= 0) cart.lines.splice(at + 1, 0, line);
    else cart.lines.unshift(line);
    return line;
  }
  function findLine(cart, ref) {
    if (ref.line) return cart.lines[ref.line - 1];
    if (ref.id == null) return undefined;
    var id = String(ref.id);
    return id.indexOf(":") >= 0 ? cart.lines.filter(function (l) { return lineKey(l) === id; })[0] : cart.lines.filter(function (l) { return String(l.variantId) === id; })[0];
  }
  function dropEmpty(cart) {
    var gone = {};
    cart.lines.forEach(function (l) { if (l.qty <= 0) gone[lineKey(l)] = 1; });
    cart.lines = cart.lines.filter(function (l) { return l.qty > 0 && !(l.parentKey && gone[l.parentKey]); });
  }
  function changeLine(cart, ref, quantity, props, plan) {
    var line = findLine(cart, ref);
    if (!line) return false;
    if (quantity !== undefined) line.qty = Math.max(0, quantity);
    if (props) line.properties = props;
    if (plan === null) delete line.sellingPlan;
    else if (plan) line.sellingPlan = plan;
    dropEmpty(cart);
    return true;
  }
  function setQuantity(cart, ref, quantity) {
    var line = ref.indexOf(":") >= 0 ? cart.lines.filter(function (l) { return lineKey(l) === ref; })[0] : cart.lines.filter(function (l) { return String(l.variantId) === ref; })[0];
    if (line) line.qty = Math.max(0, quantity);
    else if (ref.indexOf(":") < 0 && quantity > 0) { var id = Number(ref); if (findVariant(id)) addLine(cart, id, quantity); }
    dropEmpty(cart);
  }
  function stripHtml(h) { return h.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'"); }
  function planOf(product, variantId, planId) {
    if (!planId || !product.js || !product.js.variants) return null;
    var jv = product.js.variants.filter(function (v) { return v.id === variantId; })[0];
    var alloc = jv && (jv.selling_plan_allocations || []).filter(function (a) { return a.selling_plan_id === planId; })[0];
    if (!alloc) return null;
    var groups = product.js.selling_plan_groups || [];
    for (var i = 0; i < groups.length; i++) {
      var plan = groups[i].selling_plans.filter(function (p) { return p.id === planId; })[0];
      if (plan) return { alloc: alloc, plan: plan, group: groups[i] };
    }
    return null;
  }
  function linePrices(line, product, variant) {
    var plan = planOf(product, variant.id, line.sellingPlan);
    var price = plan ? plan.alloc.price : cents(variant.price);
    var compare = plan ? plan.alloc.compare_at_price : variant.compareAtPrice ? cents(variant.compareAtPrice) : null;
    var gift = line.properties._gift === "true" && price > 0;
    var fin = gift ? 0 : price;
    return { price: price, compare: compare, final: fin, discount: (price - fin) * line.qty, gift: gift, plan: plan };
  }
  var giftApplication = { type: "automatic", key: "5f4a3c0e-free-gift", title: GIFT_DISCOUNT_TITLE, description: null, value: "100.0", value_type: "percentage", allocation_method: "each", target_selection: "entitled", target_type: "line_item" };
  function featured(product, variant) {
    var src = variant.image || (product.images[0] && product.images[0].src) || null;
    var img = product.images.filter(function (i) { return i.src === src; })[0] || product.images[0];
    return { src: src, width: (img && img.width) || 1000, height: (img && img.height) || 1000 };
  }
  function itemJson(line, totalGift) {
    var f = findVariant(line.variantId), product = f.product, variant = f.variant;
    var p = linePrices(line, product, variant);
    var img = featured(product, variant);
    var defaultOnly = product.variants.length === 1 && variant.title === "Default Title";
    var item = {
      id: variant.id, properties: line.properties, quantity: line.qty, variant_id: variant.id, key: lineKey(line),
      title: defaultOnly ? product.title : product.title + " - " + variant.title,
      price: p.price, original_price: p.price, presentment_price: p.price / 100, discounted_price: p.final,
      line_price: p.final * line.qty, original_line_price: p.price * line.qty, total_discount: p.discount,
      discounts: p.gift ? [{ amount: p.discount, title: GIFT_DISCOUNT_TITLE }] : [],
      sku: variant.sku || "", grams: 0, vendor: product.vendor, taxable: true, product_id: product.id,
      product_has_only_default_variant: defaultOnly, gift_card: false, final_price: p.final, final_line_price: p.final * line.qty,
      url: "/products/" + product.handle + "?variant=" + variant.id,
      featured_image: img.src ? { aspect_ratio: img.width / img.height, alt: product.title, height: img.height, url: img.src, width: img.width } : null,
      image: img.src, handle: product.handle, requires_shipping: variant.requiresShipping, product_type: product.type || "",
      product_title: product.title, product_description: stripHtml(product.bodyHtml || ""),
      variant_title: defaultOnly ? null : variant.title, variant_options: variant.options,
      options_with_values: product.options.map(function (o, i) { return { name: o.name, value: variant.options[i] }; }),
      line_level_discount_allocations: p.gift ? [{ amount: p.discount, discount_application: assign({}, giftApplication, { total_allocated_amount: totalGift }) }] : [],
      line_level_total_discount: p.discount,
    };
    if (p.plan) item.selling_plan_allocation = {
      price_adjustments: [{ position: 1, price: p.plan.alloc.price }], price: p.plan.alloc.price, compare_at_price: p.plan.alloc.compare_at_price,
      per_delivery_price: p.plan.alloc.per_delivery_price, selling_plan: assign({}, p.plan.plan, { fixed_selling_plan: false }),
    };
    item.variant_compare_at_price = p.compare;
    item.quantity_rule = { min: 1, max: null, increment: 1 };
    item.has_components = false;
    // Shopify nested lines carry parent_relationship; gift-sync.js and cart-drawer.js read it (src/lib/cart.ts)
    if (line.parentKey) { item.parent_line_key = line.parentKey; item.parent_relationship = { parent_key: line.parentKey }; }
    return item;
  }
  function cartTotals(cart) {
    var original = 0, total = 0, count = 0;
    cart.lines.forEach(function (line) {
      var f = findVariant(line.variantId), p = linePrices(line, f.product, f.variant);
      original += p.price * line.qty; total += p.final * line.qty; count += line.qty;
    });
    return { original: original, total: total, discount: original - total, count: count };
  }
  function cartJson(cart) {
    var t = cartTotals(cart);
    var items = cart.lines.map(function (l) { return itemJson(l, t.discount); });
    return {
      token: cart.token, note: cart.note, attributes: cart.attributes, original_total_price: t.original, total_price: t.total,
      total_discount: t.discount, total_weight: 0, item_count: t.count, items: items,
      requires_shipping: items.some(function (i) { return i.requires_shipping; }), currency: "EUR", items_subtotal_price: t.total,
      cart_level_discount_applications: [], discount_codes: [],
    };
  }

  // ------------------------------------------------------------------ responses
  function json(body, status) { return { status: status || 200, type: "application/json; charset=utf-8", body: JSON.stringify(body) }; }
  function htmlResp(body, status) { return { status: status || 200, type: "text/html; charset=utf-8", body: body }; }
  function cartError(status, description, message) { return json({ status: status, message: message || "Cart Error", description: description }, status); }

  function formToObject(entries) {
    var out = {};
    entries.forEach(function (e) {
      var rawKey = e[0], value = e[1];
      if (typeof value !== "string") return;
      var parts = rawKey.replace(/\]/g, "").split("[");
      var node = out;
      parts.forEach(function (part, i) {
        var key = part === "" ? String(Object.keys(node).length) : part;
        if (i === parts.length - 1) node[key] = value;
        else node = node[key] = node[key] || {};
      });
    });
    return out;
  }
  function entriesOf(iter) { var a = []; iter.forEach(function (v, k) { a.push([k, v]); }); return a; }
  function readBody(url, body) {
    var q = formToObject(entriesOf(url.searchParams));
    if (body == null) return q;
    try {
      if (typeof FormData !== "undefined" && body instanceof FormData) return assign(q, formToObject(entriesOf(body)));
      if (body instanceof URLSearchParams) return assign(q, formToObject(entriesOf(body)));
      var text = typeof body === "string" ? body : "";
      if (text.trim().charAt(0) === "{") return assign(q, JSON.parse(text));
      return assign(q, formToObject(entriesOf(new URLSearchParams(text))));
    } catch (e) { return q; }
  }

  // Section Rendering API fallback (src/lib/render/registry.ts): the captured section of that type on the page
  var pageCache = {};
  function pageDoc(path) {
    if (!pageCache[path]) pageCache[path] = origFetch(path, { credentials: "same-origin" }).then(function (r) { return r.text(); }).then(function (t) {
      return new DOMParser().parseFromString(t, "text/html");
    }).catch(function () { return null; });
    return pageCache[path];
  }
  function renderSection(sectionId, path) {
    var type = sectionId.split("__").pop() || sectionId;
    if (sectionId === "predictive-search") return Promise.resolve(null);
    return pageDoc(path).then(function (doc) {
      if (!doc) return null;
      var els = doc.querySelectorAll('[id^="shopify-section-"]');
      for (var i = 0; i < els.length; i++) {
        var id = els[i].id.slice("shopify-section-".length);
        if (id === sectionId || id.split("__")[1] === type) return els[i].outerHTML;
      }
      return null;
    });
  }
  function renderSections(body, ids, path) {
    var out = {};
    return ids.reduce(function (p, id) {
      return p.then(function () { return renderSection(id, path).then(function (h) { out[id] = h; }); });
    }, Promise.resolve()).then(function () { return out; });
  }
  function sectionIds(v) {
    return (Array.isArray(v) ? v.map(String) : String(v == null ? "" : v).split(",")).map(function (s) { return s.trim(); }).filter(Boolean);
  }

  // ------------------------------------------------------------------ cart route (src/app/api/cart/[action])
  function cartRoute(action, url, bodyRaw) {
    var cart = parseCart(readCookie());
    var body = readBody(url, bodyRaw);
    delete body.path;
    function withSections(payload) {
      var ids = sectionIds(body.sections);
      if (!ids.length) { saveCart(cart); return Promise.resolve(json(payload)); }
      var sp = "/";
      try { sp = new URL(typeof body.sections_url === "string" ? body.sections_url : "/", location.origin).pathname; } catch (e) {}
      saveCart(cart);
      return renderSections(body, ids, sp).then(function (s) { payload.sections = s; return json(payload); });
    }
    switch (action) {
      case "get": saveCart(cart); return Promise.resolve(json(cartJson(cart)));
      case "add": {
        var requested = body.items ? list(body.items) : body.id != null ? [{ id: body.id, quantity: body.quantity, properties: body.properties, selling_plan: body.selling_plan, parent_line_key: body.parent_line_key }] : [];
        if (!requested.length) return Promise.resolve(cartError(400, "Parameter Missing or Invalid: Required parameter missing or invalid: items", "Parameter Missing or Invalid"));
        var added = [];
        for (var i = 0; i < requested.length; i++) {
          var it = requested[i], found = findVariant(int(it.id, -1));
          if (!found) return Promise.resolve(cartError(404, "Cannot find variant"));
          if (!found.variant.available) return Promise.resolve(cartError(422, "The product '" + found.product.title + "' is already sold out."));
          var plan = it.selling_plan ? int(it.selling_plan, 0) || undefined : undefined;
          added.push(addLine(cart, found.variant.id, Math.max(1, int(it.quantity, 1)), strings(it.properties), plan, typeof it.parent_line_key === "string" ? it.parent_line_key : undefined));
        }
        var disc = cartTotals(cart).discount;
        var items = added.map(function (l) { return itemJson(l, disc); });
        return withSections(body.items ? { items: items } : assign({}, items[0]));
      }
      case "change": {
        var quantity = int(body.quantity, NaN);
        var line = body.line != null ? int(body.line, 0) : undefined;
        var props = body.properties ? strings(body.properties) : undefined;
        var sp2 = body.selling_plan === null || body.selling_plan === "" ? null : body.selling_plan ? int(body.selling_plan, 0) : undefined;
        if (isNaN(quantity) && !props && sp2 === undefined) return Promise.resolve(cartError(400, "Parameter Missing or Invalid: Required parameter missing or invalid: quantity", "Parameter Missing or Invalid"));
        if (!changeLine(cart, { id: body.id, line: line }, isNaN(quantity) ? undefined : quantity, props, sp2)) return Promise.resolve(cartError(400, "Cannot find line item to update"));
        if (typeof body.note === "string") cart.note = body.note;
        return withSections(cartJson(cart));
      }
      case "update":
        if (typeof body.note === "string") cart.note = body.note;
        if (body.attributes) cart.attributes = assign({}, cart.attributes, strings(body.attributes));
        applyUpdates(cart, body.updates);
        return withSections(cartJson(cart));
      case "clear":
        cart = assign(emptyCart(), { token: cart.token });
        return withSections(cartJson(cart));
      case "submit":
        if (typeof body.note === "string") cart.note = body.note;
        applyUpdates(cart, body.updates);
        saveCart(cart);
        return Promise.resolve({ redirect: "/cart" });
    }
    return Promise.resolve(cartError(404, "Not found", "Not Found"));
  }
  function applyUpdates(cart, updates) {
    if (!updates || typeof updates !== "object") return;
    var keys = Object.keys(updates);
    if (Array.isArray(updates) || keys.every(function (k) { return /^\d+$/.test(k) && Number(k) < 1000; })) {
      var lines = cart.lines.slice();
      list(updates).forEach(function (q, i) { if (lines[i]) lines[i].qty = Math.max(0, int(q, lines[i].qty)); });
      cart.lines = cart.lines.filter(function (l) { return l.qty > 0; });
      return;
    }
    keys.forEach(function (ref) { setQuantity(cart, ref, int(updates[ref], 0)); });
  }

  // ------------------------------------------------------------------ products (src/lib/product-js.ts, api/products, api/variants)
  function productJs(p) {
    if (p.js && p.js.variants && p.js.variants.length) return p.js;
    var c = function (n) { return n == null ? null : Math.round(n * 100); };
    var prices = p.variants.map(function (v) { return c(v.price); });
    var uniq = {}; prices.forEach(function (x) { uniq[x] = 1; });
    return {
      id: p.id, title: p.title, handle: p.handle, description: p.bodyHtml, vendor: p.vendor, type: p.type, tags: p.tags,
      price: Math.min.apply(null, prices), price_min: Math.min.apply(null, prices), price_max: Math.max.apply(null, prices),
      available: p.variants.some(function (v) { return v.available; }), price_varies: Object.keys(uniq).length > 1,
      compare_at_price: c(p.variants[0] ? p.variants[0].compareAtPrice : null),
      variants: p.variants.map(function (v) {
        return {
          id: v.id, title: v.title, option1: v.options[0] || null, option2: v.options[1] || null, option3: v.options[2] || null,
          sku: v.sku, requires_shipping: v.requiresShipping, taxable: true, featured_image: v.image ? { src: v.image } : null,
          available: v.available, name: v.title === "Default Title" ? p.title : p.title + " - " + v.title,
          public_title: v.title === "Default Title" ? null : v.title, options: v.options, price: c(v.price), compare_at_price: c(v.compareAtPrice),
          quantity_rule: { min: 1, max: null, increment: 1 }, requires_selling_plan: false, selling_plan_allocations: [],
        };
      }),
      images: p.images.map(function (i) { return i.src; }), featured_image: p.images[0] ? p.images[0].src : null,
      options: p.options.map(function (o, i) { return { name: o.name, position: i + 1, values: o.values }; }),
      media: p.images.map(function (i, n) { return { alt: i.alt, id: p.id * 10 + n, position: n + 1, aspect_ratio: i.width / i.height, height: i.height, media_type: "image", src: i.src, width: i.width }; }),
      requires_selling_plan: false, selling_plan_groups: [],
    };
  }
  function money(c) { return c == null ? null : (c / 100).toFixed(2); }
  function productJson(js) {
    var images = (js.images || []).map(function (src, i) { return { id: i + 1, position: i + 1, src: src, alt: null }; });
    var feat = typeof js.featured_image === "string" ? js.featured_image : images[0] ? images[0].src : null;
    return { product: {
      id: js.id, title: js.title, handle: js.handle, vendor: js.vendor, product_type: js.type, body_html: js.description || "",
      tags: Array.isArray(js.tags) ? js.tags.join(", ") : "",
      variants: js.variants.map(function (v, i) { return { id: v.id, product_id: js.id, title: v.title, price: money(v.price), compare_at_price: money(v.compare_at_price), position: i + 1, sku: v.sku == null ? null : v.sku, available: v.available }; }),
      images: images, image: feat ? { src: feat, alt: null } : null,
    } };
  }
  var notFound = function () { return json({ status: 404, message: "Not Found", description: "Not Found" }, 404); };

  // ------------------------------------------------------------------ search (src/lib/render/search.ts)
  function norm(s) { return s.toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim(); }
  function matcher(q) {
    var terms = norm(q).split(" ").filter(Boolean);
    return function (fields) {
      if (!terms.length) return false;
      var words = norm(fields.join(" ")).split(" ");
      return terms.every(function (t, i) {
        return words.some(function (w) { return i === terms.length - 1 ? w.indexOf(t) === 0 : w === t || w.indexOf(t) === 0; });
      });
    };
  }
  function cardsData() { return data("ks-cards.json"); }
  function searchProducts(q) {
    var m = matcher(q), cards = cardsData().cards;
    return products().filter(function (p) {
      return !p.hidden && cards[p.handle] && m([p.title, p.type, p.vendor].concat(p.variants.map(function (v) { return v.title; }), p.tags));
    });
  }
  function reEsc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function card(handle, sectionId, query) {
    var d = cardsData();
    var h = d.cards[handle].split("__SECTION_ID__").join(sectionId);
    if (query) h = h.replace(new RegExp('href="/products/' + reEsc(handle) + '"', "g"), 'href="/products/' + handle + query + '"');
    return (d.style || "") + h + (d.script || "");
  }
  function pageTitle(t) { return t.replace(/\s+[–|-]\s+KittySpout\s*$/i, "").trim(); }
  function renderPredictiveSearch(q, limit) {
    limit = limit || 4;
    var m = matcher(q);
    var ps = new URLSearchParams({ _psq: q, _psid: "bb5ee6d8d", _ss: "e" });
    var link = function (i) { return ("?_pos=" + (i + 1) + "&" + ps.toString().replace(/\+/g, "%20")).replace(/&amp;/g, "&"); };
    var prods = searchProducts(q).slice(0, limit);
    var cols = collections().filter(function (c) { return c.handle !== "all" && m([c.title]); }).slice(0, limit);
    var pages = data("ks-search.json").pages.filter(function (e) { return m([pageTitle(e[1])]); }).slice(0, limit);
    var out = '<div id="shopify-section-predictive-search" class="shopify-section">';
    if (prods.length) out += "<div data-type-products>" + prods.map(function (p, i) { return card(p.handle, "predictive-search", link(i)); }).join("") + "</div>";
    if (cols.length) out += ' <div data-type-collections> <p class="h6 predictive__label">Kollektionen:</p> <ul class="no-bullets">' +
      cols.map(function (c, i) { return ' <li> <a href="/collections/' + c.handle + link(i) + '"> ' + esc(c.title) + " </a> </li>"; }).join("") + " </ul> </div>";
    if (pages.length) out += ' <div data-type-pages> <p class="h6 predictive__label">Seiten:</p> <ul class="no-bullets">' +
      pages.map(function (e, i) { return '<li> <a href="/' + e[0].replace("__", "/") + link(i) + '"> ' + esc(pageTitle(e[1])) + " </a> </li>"; }).join("") + "</ul> </div>";
    return out + " </div>";
  }
  function predictiveJson(q, limit) {
    return { resources: { results: {
      products: searchProducts(q).slice(0, limit || 10).map(function (p) {
        return { id: p.id, title: p.title, handle: p.handle, url: "/products/" + p.handle, vendor: p.vendor, type: p.type,
          price: ((p.variants[0] && p.variants[0].price) || 0).toFixed(2), image: p.images[0] ? p.images[0].src : null,
          available: p.variants.some(function (v) { return v.available; }) };
      }),
      collections: [], pages: [], articles: [], queries: [],
    } } };
  }
  var PER_PAGE = 28;
  function renderSearchMain(q, page) {
    q = q || "";
    var s = data("ks-search.json"), refs = s.sections;
    if (!refs.length) return "";
    var found = searchProducts(q);
    var pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
    page = Math.min(Math.max(1, Number(page) || 1), pages);
    var sectionId = refs[0].id;
    return refs.map(function (ref, idx) {
      var h = ref.html;
      if (idx !== 0) return h;
      h = h.replace(/(<input type="search" name="q" value=")[^"]*/, "$1" + esc(q).replace(/\$/g, "$$$$"));
      h = h.replace(/(collection-filter__item--count[^>]*>)\s*\d+ results?/, "$1" + found.length + " result" + (found.length === 1 ? "" : "s"));
      var gridStart = h.indexOf('<div class="grid grid--uniform">', h.indexOf("collection-filter__item--count"));
      var pagStart = h.indexOf('<div class="pagination"', gridStart);
      if (gridStart < 0 || pagStart < 0) return h;
      var pagEnd = h.indexOf("</div>", pagStart) + 6;
      var open = '<div class="grid grid--uniform">';
      var items = found.slice((page - 1) * PER_PAGE, page * PER_PAGE).map(function (p) { return card(p.handle, sectionId); }).join("");
      var qs = function (n) { return "/search?page=" + n + "&amp;q=" + encodeURIComponent(q); };
      var pag = "";
      if (pages > 1) {
        pag = '<div class="pagination">';
        if (page > 1) pag += ' <span class="prev"> <a href="' + qs(page - 1) + '" title="Zurück"> <svg aria-hidden="true" focusable="false" role="presentation" class="icon icon-chevron-left" viewBox="0 0 284.49 498.98"><path d="M249.49 0a35 35 0 0 1 24.75 59.75L84.49 249.49l189.75 189.74a35.002 35.002 0 1 1-49.5 49.5L10.25 274.24a35 35 0 0 1 0-49.5L224.74 10.25A34.89 34.89 0 0 1 249.49 0z"/></svg> <span class="icon__fallback-text">Zurück</span> </a> </span>';
        for (var n = 1; n <= pages; n++) pag += n === page ? ' <span class="page current">' + n + "</span>" : ' <span class="page"> <a href="' + qs(n) + '">' + n + "</a> </span>";
        var nm = h.slice(pagStart, pagEnd + 400).match(/<span class="next">[\s\S]*?<\/span>\s*<\/a>\s*<\/span>/);
        if (page < pages && nm) pag += " " + nm[0].replace(/href="[^"]*"/, 'href="' + qs(page + 1) + '"');
        pag += " </div>";
      }
      var nextSpan = h.indexOf('<span class="next">', pagStart);
      var realEnd = nextSpan > 0 ? h.indexOf("</div>", h.indexOf("</span>", h.indexOf("</a>", nextSpan))) + 6 : pagEnd;
      return h.slice(0, gridStart) + open + " " + items + pag + h.slice(realEnd);
    }).join("\n");
  }

  // ------------------------------------------------------------------ Alia backend (src/app/alia/[...path])
  function alia(p, method, bodyRaw) {
    var j = function (name) { return { status: 200, type: "application/json; charset=utf-8", body: JSON.stringify(data("ks-alia-" + name)) }; };
    if (p === "launcher/users/partial") return j("users-partial.json");
    if (p === "launcher/users") return j("users.json");
    // the app refetches the visitor (GET /users) and reads user.profile from it; an empty object broke prism nodes
    if (p === "users" && method === "GET") return json((data("ks-alia-users.json") || {}).user || {});
    if (p === "launcher/user-flows") return j("user-flows.json");
    if (p === "user/claimed-rewards/all") return j("claimed-rewards.json");
    if (p === "user/settings") return j("settings.json");
    var parsed = {};
    try { parsed = typeof bodyRaw === "string" ? JSON.parse(bodyRaw) : {}; } catch (e) {}
    if (p === "user/user-flows" && method === "PUT") return json({ state: parsed, updatedAt: new Date().toISOString() });
    if (p === "launcher/user-actions" && method === "POST")
      return json(assign({}, parsed, { type: parsed && parsed.data && parsed.data.type, id: 1, createdAt: new Date().toISOString() }));
    return method === "GET" ? json({}) : { status: 204, type: "text/plain", body: "" };
  }

  // ------------------------------------------------------------------ router (src/proxy.ts)
  /** -> null (not ours) | Promise<{status,type,body}|{redirect}> */
  function route(method, rawUrl, body) {
    var url;
    try { url = new URL(rawUrl, location.href); } catch (e) { return null; }
    if (url.origin !== location.origin) {
      if (/(^|\.)alia-prod\.com$/.test(url.hostname)) return Promise.resolve(alia(url.pathname.replace(/^\//, ""), method, body));
      return null;
    }
    var path = url.pathname;
    if (path === "/cart.js" || path === "/cart.json") return cartRoute("get", url, body);
    var ca = path.match(/^\/cart\/(add|change|update|clear)(?:\.js|\.json)?$/);
    if (ca) return cartRoute(ca[1], url, body);
    if (path === "/cart" && method === "POST") return cartRoute("submit", url, body);
    var pj = path.match(/^\/products\/([^/]+)\.(js|json)$/);
    if (pj) {
      var prod = getProduct(decodeURIComponent(pj[1]));
      if (!prod) return Promise.resolve(notFound());
      var js = productJs(prod);
      return Promise.resolve(json(pj[2] === "json" ? productJson(js) : js));
    }
    var vj = path.match(/^\/variants\/(\d+)\.js$/);
    if (vj) {
      var f = findVariant(Number(vj[1]));
      if (!f) return Promise.resolve(notFound());
      var pjs = productJs(f.product);
      var v = pjs.variants.filter(function (x) { return x.id === f.variant.id; })[0];
      return Promise.resolve(json(assign({}, v, { product_id: f.product.id })));
    }
    if (path.indexOf("/search/suggest") === 0) {
      var q = url.searchParams.get("q") || "", sid = url.searchParams.get("section_id");
      var limit = parseInt(url.searchParams.get("resources[limit]") || "4", 10) || 4;
      if (sid || !/\.json$/.test(path)) {
        if (sid && sid !== "predictive-search") return Promise.resolve(htmlResp("", 404));
        return Promise.resolve(htmlResp(renderPredictiveSearch(q, limit)));
      }
      return Promise.resolve(json(predictiveJson(q, limit)));
    }
    if (path.indexOf("/alia/") === 0 && !/^\/alia\/public\/.*\.js$/.test(path)) return Promise.resolve(alia(path.slice(6), method, body));
    if (/^\/(?:launcher|user|users|prisms|poll-answers|lesson-status|shortlinks)(?:\/|$)/.test(path)) return Promise.resolve(alia(path.slice(1), method, body));
    if (url.searchParams.has("section_id") || url.searchParams.has("sections")) {
      var sections = url.searchParams.get("sections");
      if (sections != null) return renderSections({}, sectionIds(sections), path).then(json);
      return renderSection(url.searchParams.get("section_id") || "", path).then(function (h) { return h == null ? htmlResp("", 404) : htmlResp(h); });
    }
    return null;
  }

  // ------------------------------------------------------------------ fetch
  window.fetch = function (input, init) {
    var method = ((init && init.method) || (input && input.method) || "GET").toUpperCase();
    var rawUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input && input.url;
    var body = init && init.body;
    var handled;
    try { handled = route(method, rawUrl, body); } catch (e) { console.error("[ks-shim]", e); handled = null; }
    if (handled) {
      return handled.then(function (r) {
        if (r.redirect) return origFetch(r.redirect, { credentials: "same-origin" });
        return new Response(r.status === 204 ? null : r.body, { status: r.status, headers: { "content-type": r.type } });
      });
    }
    var mapped = mapUrl(rawUrl);
    if (mapped) return origFetch(typeof input === "string" || input instanceof URL ? mapped : new Request(mapped, input), init);
    return origFetch(input, init);
  };

  // ------------------------------------------------------------------ XMLHttpRequest
  OrigXHR.prototype.open = function (method, url) {
    this.__ks = { method: String(method || "GET").toUpperCase(), url: String(url), async: arguments.length < 3 || arguments[2] !== false };
    var mapped = mapUrl(String(url));
    var args = Array.prototype.slice.call(arguments);
    if (mapped) args[1] = mapped;
    return origOpen.apply(this, args);
  };
  OrigXHR.prototype.setRequestHeader = function () {
    if (this.__ks && this.__ks.fake) return;
    return origSetHeader.apply(this, arguments);
  };
  OrigXHR.prototype.send = function (body) {
    var st = this.__ks, xhr = this, handled = null;
    if (st) { try { handled = route(st.method, st.url, body); } catch (e) { console.error("[ks-shim]", e); } }
    if (!handled) return origSend.apply(this, arguments);
    st.fake = true;
    handled.then(function (r) {
      if (r.redirect) { location.href = r.redirect; return; }
      var text = r.body || "";
      var def = function (k, v) { Object.defineProperty(xhr, k, { configurable: true, get: function () { return v; } }); };
      def("readyState", 4); def("status", r.status); def("statusText", r.status === 200 ? "OK" : "");
      def("responseText", text); def("responseURL", new URL(st.url, location.href).href);
      def("response", xhr.responseType === "json" ? (text ? JSON.parse(text) : null) : text);
      xhr.getResponseHeader = function (n) { return /content-type/i.test(n) ? r.type : null; };
      xhr.getAllResponseHeaders = function () { return "content-type: " + r.type + "\r\n"; };
      ["readystatechange", "load", "loadend"].forEach(function (t) {
        try { xhr.dispatchEvent(new ProgressEvent(t)); } catch (e) { xhr.dispatchEvent(new Event(t)); }
      });
    });
  };

  // ------------------------------------------------------------------ checkout
  // The store holds the clone's products (sync_products.py; ks-variant-map.json: clone variant id -> store variant
  // id). A cart permalink (/cart/<id>:<qty>,...) gives this cookie cart to Shopify, which opens its own checkout.
  function checkoutUrl(from) {
    var map = data("ks-variant-map-b8314fa999.json") || {};
    var qty = {}, order = [];
    parseCart(readCookie()).lines.forEach(function (l) {
      var id = map[String(l.variantId)];
      if (!id) return;
      if (!qty[id]) { qty[id] = 0; order.push(id); }
      qty[id] += l.qty;
    });
    if (!order.length) return null;
    var code = "";
    try { code = new URL(from || "/checkout", location.href).searchParams.get("discount") || ""; } catch (e) {}
    if (!code) { try { code = sessionStorage.getItem("cd_discount") || ""; } catch (e) {} }
    return "/cart/" + order.map(function (id) { return id + ":" + qty[id]; }).join(",") + (code ? "?discount=" + encodeURIComponent(code.trim()) : "");
  }
  window.KS_checkout = function (from) {
    var url = checkoutUrl(from);
    location.href = url || "/cart";
  };

  // ------------------------------------------------------------------ navigation: cart forms, checkout
  // the clone's server took these POSTs; on Shopify they would reach the real cart/checkout, so route them
  // to the cookie cart. Returns true when the submission was taken over.
  function KS_routeForm(form, submitter) {
    var action;
    try { action = new URL(form.getAttribute("action") || location.href, location.href); } catch (e) { return false; }
    if (action.origin !== location.origin) return false;
    var method = (form.getAttribute("method") || "GET").toUpperCase();
    var p = action.pathname;
    if (p === "/checkout" || p.indexOf("/checkouts/") === 0) { window.KS_checkout(action.href); return true; }
    if (method === "POST" && (p === "/cart/add" || p === "/cart/add.js" || p === "/cart")) {
      var fd = new FormData(form);
      if (submitter && submitter.name) fd.append(submitter.name, submitter.value || "");
      cartRoute(p === "/cart" ? "submit" : "add", action, fd).then(function () { location.href = "/cart"; });
      return true;
    }
    return false;
  }
  // bubble phase: theme handlers (ajax add to cart, terms checks) run first and may cancel
  document.addEventListener("submit", function (ev) {
    var form = ev.target;
    if (!form || form.tagName !== "FORM" || ev.defaultPrevented) return;
    if (KS_routeForm(form, ev.submitter)) ev.preventDefault();
  }, false);
  // form.submit() / requestSubmit-less native submits fire no submit event
  var KS_nativeSubmit = HTMLFormElement.prototype.submit;
  HTMLFormElement.prototype.submit = function () {
    if (KS_routeForm(this, null)) return;
    return KS_nativeSubmit.apply(this, arguments);
  };
  // checkout buttons: Shopify's own cart is empty, so /checkout would answer with the home page; send this cart
  // to the store's checkout instead. Take the click first (window, capture phase), before any theme handler
  window.addEventListener("click", function (ev) {
    var b = ev.target && ev.target.closest && ev.target.closest('button[name="checkout"],input[name="checkout"],[data-checkout],.cd-checkout');
    if (!b || b.disabled) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    window.KS_checkout();
  }, true);
  document.addEventListener("click", function (ev) {
    var a = ev.target && ev.target.closest && ev.target.closest("a[href]");
    if (!a) return;
    try {
      var u = new URL(a.getAttribute("href"), location.href);
      if (u.origin === location.origin && (u.pathname === "/checkout" || u.pathname.indexOf("/checkouts/") === 0)) { ev.preventDefault(); window.KS_checkout(u.href); }
    } catch (e) {}
  }, true);

  // ------------------------------------------------------------------ Trustpilot TrustBox frames
  // Shopify serves a theme .html asset with "CSP: sandbox" (no allow-same-origin), so the captured TrustBox page
  // loses its relative main.js and cannot read its data (/tp/trustbox-data/<id>). Load it instead as a blob
  // document of this origin: main.js gets its theme URL, and XHRs go through this page's mapUrl. The widget reads
  // its settings from location.search or location.hash, so the query moves to the blob URL's hash.
  var tpBlobs = {};
  function tpFrame(raw) {
    var u;
    try { u = new URL(String(raw), location.href); } catch (e) { return null; }
    var k = u.origin === location.origin && u.pathname.match(/^\/tp\/trustboxes\/([0-9a-f]+)\/index\.html$/);
    if (!k) return null;
    if (!tpBlobs[k[1]]) {
      var page = resolveAsset(u.pathname, ""), js = resolveAsset("/tp/trustboxes/" + k[1] + "/main.js", "");
      if (!page || !js) return null;
      var x = new XMLHttpRequest();
      x.open("GET", page, false);
      x.send();
      if (x.status !== 200) return null;
      var boot = "<script>(function(){var P=parent,b=P.location.href,M=function(v){try{var m=P.KS.mapUrl(new URL(String(v),b).href);return m&&new URL(m,b).href}catch(e){return null}};"
        + "var o=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(){var a=[].slice.call(arguments),m=M(a[1]);if(m)a[1]=m;return o.apply(this,a)};"
        + "if(window.fetch){var f=window.fetch;window.fetch=function(r,i){var m=typeof r==='string'&&M(r);return f.call(this,m||r,i)}}})()<\/script>";
      var html = x.responseText.replace(/<script([^>]*)\ssrc="main\.js"/, '<script$1 src="' + new URL(js, location.href).href + '"');
      html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, function (h) { return h + boot; }) : boot + html;
      tpBlobs[k[1]] = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    }
    var q = u.search.slice(1), h = u.hash.slice(1);
    return tpBlobs[k[1]] + "#" + q + (q && h ? "&" : "") + h;
  }

  // ------------------------------------------------------------------ dynamic asset URLs (script/img/link/source/video)
  function KS_patchUrlProps() {
    var props = [["HTMLScriptElement", "src"], ["HTMLImageElement", "src"], ["HTMLLinkElement", "href"], ["HTMLSourceElement", "src"],
      ["HTMLMediaElement", "src"], ["HTMLIFrameElement", "src"]];
    props.forEach(function (pp) {
      var C = window[pp[0]];
      if (!C) return;
      var d = Object.getOwnPropertyDescriptor(C.prototype, pp[1]);
      if (!d || !d.set) return;
      Object.defineProperty(C.prototype, pp[1], {
        configurable: true, enumerable: d.enumerable, get: d.get,
        set: function (v) { var m = (pp[0] === "HTMLIFrameElement" && tpFrame(v)) || mapUrl(String(v)); return d.set.call(this, m || v); },
      });
    });
    var srcset = function (v) {
      return String(v).split(",").map(function (c) {
        var t = c.trim().split(/\s+/), m = mapUrl(t[0]);
        if (m) t[0] = m;
        return t.join(" ");
      }).join(", ");
    };
    ["HTMLImageElement", "HTMLSourceElement"].forEach(function (n) {
      var C = window[n], d = C && Object.getOwnPropertyDescriptor(C.prototype, "srcset");
      if (!d || !d.set) return;
      Object.defineProperty(C.prototype, "srcset", { configurable: true, enumerable: d.enumerable, get: d.get, set: function (v) { return d.set.call(this, srcset(v)); } });
    });
    var origSetAttr = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      var n = String(name).toLowerCase();
      if ((n === "src" || n === "href" || n === "data-src" || n === "poster") && typeof value === "string") {
        var m = (n === "src" && this.tagName === "IFRAME" && tpFrame(value)) || mapUrl(value);
        if (m) value = m;
      } else if ((n === "srcset" || n === "data-srcset") && typeof value === "string") value = srcset(value);
      return origSetAttr.call(this, name, value);
    };
  }

  window.KS = { renderSearchMain: renderSearchMain, mapUrl: mapUrl, cart: function () { return cartJson(parseCart(readCookie())); } };
})();

/* header cart dot (as on kittyspout.com): .cart-link__bubble--visible while the cart holds items */
(function () {
  function show(count) {
    document.querySelectorAll(".cart-link__bubble").forEach(function (b) {
      b.classList.toggle("cart-link__bubble--visible", count > 0);
      b.textContent = count > 0 ? String(count) : "";
      b.style.cssText = count > 0 ? "width:auto;height:18px;min-width:18px;padding:0 4px;border-width:1px;border-radius:9px;color:#fff;font-size:11px;font-weight:700;line-height:16px;text-align:center;box-sizing:border-box;top:-6px;right:-8px" : "";
    });
  }
  function load() {
    fetch("/cart.js", { headers: { "X-Requested-With": "XMLHttpRequest" } })
      .then(function (r) { return r.json(); }).then(function (c) { show(c.item_count); }).catch(function () {});
  }
  document.addEventListener("cart:updated", function (e) {
    var cart = e.detail && e.detail.cart;
    cart && typeof cart.item_count === "number" ? show(cart.item_count) : load();
  });
  var nativeFetch = window.fetch;
  window.fetch = function (input) {
    var p = nativeFetch.apply(this, arguments);
    var url = typeof input === "string" ? input : (input && input.url) || "";
    if (/\/cart\/(add|change|update|clear)/.test(url)) p.then(function () { setTimeout(load, 300); }, function () {});
    return p;
  };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", load) : load();
})();

/* German subtitles for the English-speaking videos (cues in ks-subs-de.json, keyed by the video's 32-hex id) */
(function () {
  var style = document.createElement("style");
  style.textContent = "video::cue{font-family:Poppins,Arial,sans-serif;font-size:15px;line-height:1.35;color:#fff;background:rgba(0,0,0,.72)}";
  (document.head || document.documentElement).appendChild(style);
  fetch((window.KS_ASSETS || "/") + "ks-subs-de-012354832d.json").then(function (r) { return r.json(); }).then(function (subs) {
    var done = typeof WeakSet === "function" ? new WeakSet() : { has: function () { return false; }, add: function () {} };
    function scan() {
      document.querySelectorAll("video").forEach(function (v) {
        if (done.has(v)) return;
        var urls = [v.currentSrc, v.src, v.getAttribute("data-src")];
        v.querySelectorAll("source").forEach(function (s) { urls.push(s.src, s.getAttribute("data-src")); });
        var ids = urls.join(" ").match(/[0-9a-f]{32}/g) || [];
        var id = ids.filter(function (x) { return subs[x]; })[0];
        if (!id) return;
        done.add(v);
        var track = v.addTextTrack("subtitles", "Deutsch", "de");
        subs[id].forEach(function (c) { try { track.addCue(new VTTCue(c[0], c[1], c[2])); } catch (e) {} });
        track.mode = "showing";
      });
    }
    scan();
    new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["src"] });
  }).catch(function () {});
})();

/* Cart drawer: reservation countdown (above the subtotal) and trust + review block (under the payment badges),
   like the KittySpout checkout. The countdown starts at 7:00 on first view and is kept per browser tab. */
(function () {
  var KEY = "ks-cart-reserve-end", DUR = 7 * 60 * 1000;
  var css = document.createElement("style");
  css.textContent =
    ".ks-reserve{display:flex;align-items:center;gap:10px;background:#fdf1f1;border:1px solid #f5cccc;border-radius:12px;padding:12px 14px;margin:0 0 12px;font-size:14px;line-height:1.35;color:#1a1a1a}" +
    ".ks-reserve svg{flex:0 0 18px}.ks-reserve b{font-variant-numeric:tabular-nums}" +
    ".ks-trust{margin:14px 0 4px;border:1px solid #e6e6e6;border-radius:12px;padding:14px 16px;background:#fff;font-size:14px;color:#1a1a1a;text-align:left}" +
    ".ks-trust h4{margin:0 0 8px;font-size:15px;font-weight:600;text-align:center}" +
    ".ks-trust ul{list-style:none;margin:0 0 12px;padding:0}.ks-trust li{display:flex;gap:8px;align-items:center;padding:3px 0}" +
    ".ks-trust li:before{content:'\\2713';color:#DD9933;font-weight:700}" +
    ".ks-review{border-top:1px solid #eee;padding-top:12px}.ks-stars{display:flex;gap:2px;margin-bottom:6px}" +
    ".ks-stars i{width:18px;height:18px;background:#00b67a;display:flex;align-items:center;justify-content:center;color:#fff;font-style:normal;font-size:12px}" +
    ".ks-review p{margin:0 0 6px}.ks-review em{color:#777;font-size:13px}";
  (document.head || document.documentElement).appendChild(css);

  function end() {
    var e = +sessionStorage.getItem(KEY);
    if (!e || e < Date.now()) { e = Date.now() + DUR; sessionStorage.setItem(KEY, e); }
    return e;
  }
  function fmt(ms) { var s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }

  function inject() {
    var foot = document.querySelector("#CartDrawer .cd-footer, .cd-footer");
    if (!foot) return;
    if (!foot.querySelector(".ks-reserve")) {
      var r = document.createElement("div");
      r.className = "ks-reserve";
      r.innerHTML = '<svg width="18" height="18" viewBox="0 0 20 20" fill="none"><circle cx="10" cy="10" r="8.5" stroke="#d72c0d" stroke-width="1.6"/><path d="M10 5.5v5.5" stroke="#d72c0d" stroke-width="1.8" stroke-linecap="round"/><circle cx="10" cy="14" r="1.1" fill="#d72c0d"/></svg>' +
        '<span>Aufgrund hoher Nachfrage ist Ihre Bestellung reserviert für: <b class="ks-reserve-t">7:00</b> Minuten</span>';
      var sub = foot.querySelector("[data-subtotal-row]") || foot.firstChild;
      foot.insertBefore(r, sub);
    }
    if (!foot.querySelector(".ks-trust")) {
      var t = document.createElement("div");
      t.className = "ks-trust";
      t.innerHTML = "<h4>Warum über 600.000 Kunden KittySpout vertrauen</h4>" +
        "<ul><li>365 Tage Zufriedenheitsgarantie</li><li>Versand in 1–2 Werktagen</li><li>Sichere, verschlüsselte Zahlung</li></ul>" +
        '<div class="ks-review"><div class="ks-stars"><i>★</i><i>★</i><i>★</i><i>★</i><i>★</i></div>' +
        "<p><b>Mein Paket kam pünktlich an …</b></p>" +
        "<p>Mein Paket kam pünktlich und vollständig an. Ich wurde regelmäßig über die Lieferung informiert, und im Paket lagen zwei richtig coole Katzenspielzeuge, die meine Katze liebt.</p>" +
        "<em>Tam Green, Juni 2026</em></div>";
      var pay = foot.querySelector(".cd-payment");
      pay && pay.parentNode ? pay.parentNode.insertBefore(t, pay.nextSibling) : foot.appendChild(t);
    }
  }
  function tick() {
    var left = end() - Date.now();
    document.querySelectorAll(".ks-reserve-t").forEach(function (el) { el.textContent = fmt(left); });
  }
  function start() {
    inject();
    new MutationObserver(inject).observe(document.documentElement, { childList: true, subtree: true });
    tick();
    setInterval(tick, 1000);
  }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", start) : start();
})();
