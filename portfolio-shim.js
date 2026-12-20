/*
 * Portfolio shim (GitHub Pages, static hosting).
 *
 * The local version of this reproduction answers the Shopify storefront endpoints the original theme scripts call
 * with Next.js route handlers. GitHub Pages only serves files, so this script, loaded first in <head>, answers them
 * in the browser:
 *   /cart.js, /cart/{add,change,update,clear}.js   -> cart kept in localStorage (same JSON shape as Shopify)
 *   /products/<handle>.js|.json, /variants/<id>.js -> pre-rendered payloads (shim-data/)
 *   /search/suggest                                 -> predictive search on a pre-rendered index
 *   ?section_id= / ?sections=                       -> Section Rendering API from the static pages' markup
 * It also keeps every root-relative URL under the /kittyspout-demo/ prefix, falls back to the original image when a
 * Shopify CDN size variant was not captured, and disables checkout and form submissions (portfolio demo).
 */
(function () {
  "use strict";
  var BASE = "/kittyspout-demo";
  var CART_KEY = "ks_demo_cart";
  var GIFT_TITLE = "FREE";
  var PAYMENT_MSG = "Démo portfolio : paiement désactivé.";
  var FORM_MSG = "Démo portfolio : l'envoi de formulaires est désactivé.";

  // The live store sends a fountain added to the cart straight to checkout (straight-to-checkout.js): in the demo,
  // checkout is disabled, so the cart drawer opens instead.
  window.__ksStraightToCheckout = true;

  var origFetch = window.fetch.bind(window);

  /* ---------------------------------------------------------------- URLs */

  function fixPath(v) {
    if (typeof v !== "string" || v.charAt(0) !== "/" || v.charAt(1) === "/") return v;
    if (v === BASE || v.indexOf(BASE + "/") === 0 || v.indexOf(BASE + "?") === 0 || v.indexOf(BASE + "#") === 0) return v;
    return BASE + v;
  }
  function fixSrcset(v) {
    if (typeof v !== "string") return v;
    return v.replace(/(^|,\s*)(\/[^\s,]*)/g, function (_a, sep, url) {
      return sep + fixPath(url);
    });
  }
  function stripBase(pathname) {
    if (pathname === BASE) return "/";
    return pathname.indexOf(BASE + "/") === 0 ? pathname.slice(BASE.length) : pathname;
  }
  function decode(s) {
    try {
      return decodeURIComponent(s);
    } catch (e) {
      return s;
    }
  }

  function patchProp(proto, prop, fix) {
    if (!proto) return;
    var d = Object.getOwnPropertyDescriptor(proto, prop);
    if (!d || !d.set || !d.configurable) return;
    Object.defineProperty(proto, prop, {
      configurable: true,
      enumerable: d.enumerable,
      get: d.get,
      set: function (v) {
        d.set.call(this, fix(v));
      },
    });
  }
  patchProp(window.HTMLScriptElement && HTMLScriptElement.prototype, "src", fixPath);
  patchProp(window.HTMLImageElement && HTMLImageElement.prototype, "src", fixPath);
  patchProp(window.HTMLImageElement && HTMLImageElement.prototype, "srcset", fixSrcset);
  patchProp(window.HTMLSourceElement && HTMLSourceElement.prototype, "src", fixPath);
  patchProp(window.HTMLSourceElement && HTMLSourceElement.prototype, "srcset", fixSrcset);
  patchProp(window.HTMLMediaElement && HTMLMediaElement.prototype, "src", fixPath);
  patchProp(window.HTMLLinkElement && HTMLLinkElement.prototype, "href", fixPath);
  patchProp(window.HTMLIFrameElement && HTMLIFrameElement.prototype, "src", fixPath);
  patchProp(window.HTMLAnchorElement && HTMLAnchorElement.prototype, "href", fixPath);
  patchProp(window.HTMLFormElement && HTMLFormElement.prototype, "action", fixPath);

  var URL_ATTRS = { src: fixPath, href: fixPath, action: fixPath, poster: fixPath, "data-src": fixPath, srcset: fixSrcset, "data-srcset": fixSrcset };
  var origSetAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    var fix = URL_ATTRS[String(name).toLowerCase()];
    return origSetAttribute.call(this, name, fix ? fix(value) : value);
  };
  ["pushState", "replaceState"].forEach(function (m) {
    var orig = history[m];
    history[m] = function (state, title, url) {
      return orig.call(this, state, title, typeof url === "string" ? fixPath(url) : url);
    };
  });

  // markup inserted with innerHTML by theme / app scripts
  function fixTree(root) {
    if (!root || root.nodeType !== 1) return;
    var nodes = root.matches && root.matches("[src],[href],[srcset],[action]") ? [root] : [];
    if (root.querySelectorAll) nodes = nodes.concat(Array.prototype.slice.call(root.querySelectorAll('[src^="/"],[href^="/"],[srcset],[action^="/"]')));
    nodes.forEach(function (el) {
      ["src", "href", "action"].forEach(function (a) {
        var v = el.getAttribute(a);
        if (v && fixPath(v) !== v) origSetAttribute.call(el, a, fixPath(v));
      });
      var s = el.getAttribute("srcset");
      if (s && fixSrcset(s) !== s) origSetAttribute.call(el, "srcset", fixSrcset(s));
    });
  }
  new MutationObserver(function (records) {
    records.forEach(function (r) {
      for (var i = 0; i < r.addedNodes.length; i++) fixTree(r.addedNodes[i]);
    });
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Shopify's CDN renders any image size on request (name_160x160.png); only the sizes the pages used were
  // captured: a missing variant falls back to the original file.
  var SIZE = /_(?:\d+x\d*|x\d+|pico|icon|thumb|small|compact|medium|large|grande|original|master)(?:_crop_(?:top|center|bottom|left|right))?(?:@\dx)?(?=\.[a-z0-9]+(?:[?#]|$))/i;
  document.addEventListener(
    "error",
    function (e) {
      var el = e.target;
      if (!el || (el.tagName !== "IMG" && el.tagName !== "SOURCE")) return;
      var src = el.getAttribute("src") || "";
      var step = Number(el.getAttribute("data-ks-fallback") || 0);
      var next = step === 0 ? src.replace(SIZE, "") : step === 1 ? src.replace(SIZE, "").replace(/\.webp(?=[?#]|$)/i, ".png") : null;
      if (!next || next === src) {
        if (step === 0 && /\.webp(?=[?#]|$)/i.test(src)) next = src.replace(/\.webp(?=[?#]|$)/i, ".png");
        else return;
      }
      origSetAttribute.call(el, "data-ks-fallback", String(step + 1));
      if (el.tagName === "IMG") el.removeAttribute("srcset");
      origSetAttribute.call(el, "src", next);
    },
    true,
  );

  /* ---------------------------------------------------------------- data */

  var catalogPromise = null;
  function catalog() {
    if (!catalogPromise)
      catalogPromise = origFetch(BASE + "/shim-data/cart-catalog.json").then(function (r) {
        return r.json();
      });
    return catalogPromise;
  }
  var productCache = {};
  function productPayload(handle) {
    if (!productCache[handle])
      productCache[handle] = origFetch(BASE + "/shim-data/products/" + encodeURIComponent(handle) + ".json").then(function (r) {
        return r.ok ? r.json() : null;
      });
    return productCache[handle];
  }
  var searchPromise = null;
  function searchIndex() {
    if (!searchPromise)
      searchPromise = origFetch(BASE + "/shim-data/search-index.json").then(function (r) {
        return r.json();
      });
    return searchPromise;
  }

  /* ---------------------------------------------------------------- cart (port of the local version's src/lib/cart.ts) */

  function rnd(n) {
    var s = "";
    var a = new Uint8Array(n);
    (window.crypto || window.msCrypto).getRandomValues(a);
    for (var i = 0; i < n; i++) s += ("0" + a[i].toString(16)).slice(-2);
    return s;
  }
  function emptyCart() {
    return { token: rnd(12) + "?key=" + rnd(16), note: "", attributes: {}, lines: [] };
  }
  function loadCart(cat) {
    var c;
    try {
      c = JSON.parse(localStorage.getItem(CART_KEY) || "null");
    } catch (e) {
      c = null;
    }
    if (!c || !Array.isArray(c.lines)) c = emptyCart();
    c.lines = c.lines.filter(function (l) {
      return l && cat.variants[l.variantId] && l.qty > 0;
    });
    return c;
  }
  function saveCart(c) {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(c));
    } catch (e) {
      /* private mode: cart lasts for the page */
    }
  }
  function lineKey(l) {
    return l.variantId + ":" + l.uid;
  }
  function sameLine(a, variantId, props, plan) {
    return a.variantId === variantId && JSON.stringify(a.properties) === JSON.stringify(props) && (a.sellingPlan || 0) === (plan || 0);
  }
  function addLine(c, variantId, qty, props, plan, parentKey) {
    for (var i = 0; i < c.lines.length; i++) {
      if (sameLine(c.lines[i], variantId, props, plan)) {
        c.lines[i].qty += qty;
        return c.lines[i];
      }
    }
    var line = { uid: rnd(16), variantId: variantId, qty: qty, properties: props };
    if (plan) line.sellingPlan = plan;
    if (parentKey) line.parentKey = parentKey;
    c.lines.unshift(line);
    return line;
  }
  function dropEmpty(c) {
    var gone = {};
    c.lines.forEach(function (l) {
      if (l.qty <= 0) gone[lineKey(l)] = true;
    });
    c.lines = c.lines.filter(function (l) {
      return l.qty > 0 && !(l.parentKey && gone[l.parentKey]);
    });
  }
  function findLine(c, ref) {
    if (ref.line) return c.lines[ref.line - 1];
    if (ref.id == null) return undefined;
    var id = String(ref.id);
    return c.lines.find(function (l) {
      return id.indexOf(":") >= 0 ? lineKey(l) === id : String(l.variantId) === id;
    });
  }
  function planOf(cat, line) {
    if (!line.sellingPlan) return null;
    var v = cat.variants[line.variantId];
    var p = cat.products[v.handle];
    var alloc = (v.allocations || []).find(function (a) {
      return a.selling_plan_id === line.sellingPlan;
    });
    if (!alloc) return null;
    for (var g = 0; g < (p.plans || []).length; g++) {
      var plan = p.plans[g].selling_plans.find(function (x) {
        return x.id === line.sellingPlan;
      });
      if (plan) return { alloc: alloc, plan: plan };
    }
    return null;
  }
  function linePrices(cat, line) {
    var v = cat.variants[line.variantId];
    var plan = planOf(cat, line);
    var price = plan ? plan.alloc.price : v.price;
    var compare = plan ? plan.alloc.compare_at_price : v.compare;
    var gift = line.properties._gift === "true" && price > 0;
    var fin = gift ? 0 : price;
    return { price: price, compare: compare, final: fin, discount: (price - fin) * line.qty, gift: gift, plan: plan };
  }
  function totals(cat, c) {
    var original = 0,
      total = 0,
      count = 0;
    c.lines.forEach(function (l) {
      var p = linePrices(cat, l);
      original += p.price * l.qty;
      total += p.final * l.qty;
      count += l.qty;
    });
    return { original: original, total: total, discount: original - total, count: count };
  }
  function itemJson(cat, line, totalGift) {
    var v = cat.variants[line.variantId];
    var p = cat.products[v.handle];
    var lp = linePrices(cat, line);
    var img = v.image;
    var item = {
      id: line.variantId,
      properties: line.properties,
      quantity: line.qty,
      variant_id: line.variantId,
      key: lineKey(line),
      title: p.single ? p.title : p.title + " - " + v.title,
      price: lp.price,
      original_price: lp.price,
      presentment_price: lp.price / 100,
      discounted_price: lp.final,
      line_price: lp.final * line.qty,
      original_line_price: lp.price * line.qty,
      total_discount: lp.discount,
      discounts: lp.gift ? [{ amount: lp.discount, title: GIFT_TITLE }] : [],
      sku: v.sku,
      grams: 0,
      vendor: p.vendor,
      taxable: true,
      product_id: p.id,
      product_has_only_default_variant: p.single,
      gift_card: false,
      final_price: lp.final,
      final_line_price: lp.final * line.qty,
      url: BASE + "/products/" + v.handle + "?variant=" + line.variantId,
      featured_image: img ? { aspect_ratio: img.width / img.height, alt: p.title, height: img.height, url: img.src, width: img.width } : null,
      image: img ? img.src : null,
      handle: v.handle,
      requires_shipping: v.shipping,
      product_type: p.type,
      product_title: p.title,
      product_description: p.description,
      variant_title: p.single ? null : v.title,
      variant_options: v.options,
      options_with_values: p.options.map(function (name, i) {
        return { name: name, value: v.options[i] };
      }),
      line_level_discount_allocations: lp.gift
        ? [
            {
              amount: lp.discount,
              discount_application: {
                type: "automatic",
                key: "5f4a3c0e-free-gift",
                title: GIFT_TITLE,
                description: null,
                value: "100.0",
                value_type: "percentage",
                allocation_method: "each",
                target_selection: "entitled",
                target_type: "line_item",
                total_allocated_amount: totalGift,
              },
            },
          ]
        : [],
      line_level_total_discount: lp.discount,
      variant_compare_at_price: lp.compare,
      quantity_rule: { min: 1, max: null, increment: 1 },
      has_components: false,
    };
    if (lp.plan)
      item.selling_plan_allocation = {
        price_adjustments: [{ position: 1, price: lp.plan.alloc.price }],
        price: lp.plan.alloc.price,
        compare_at_price: lp.plan.alloc.compare_at_price,
        per_delivery_price: lp.plan.alloc.per_delivery_price,
        selling_plan: Object.assign({}, lp.plan.plan, { fixed_selling_plan: false }),
      };
    if (line.parentKey) item.parent_line_key = line.parentKey;
    return item;
  }
  function cartJson(cat, c) {
    var t = totals(cat, c);
    var items = c.lines.map(function (l) {
      return itemJson(cat, l, t.discount);
    });
    return {
      token: c.token,
      note: c.note,
      attributes: c.attributes,
      original_total_price: t.original,
      total_price: t.total,
      total_discount: t.discount,
      total_weight: 0,
      item_count: t.count,
      items: items,
      requires_shipping: items.some(function (i) {
        return i.requires_shipping;
      }),
      currency: "USD",
      items_subtotal_price: t.total,
      cart_level_discount_applications: [],
      discount_codes: [],
    };
  }

  function int(v, fallback) {
    var n = parseInt(String(v), 10);
    return isFinite(n) ? n : fallback;
  }
  function list(v) {
    return Array.isArray(v) ? v : v && typeof v === "object" ? Object.keys(v).map(function (k) {
      return v[k];
    }) : [];
  }
  function strings(v) {
    var out = {};
    if (v && typeof v === "object")
      Object.keys(v).forEach(function (k) {
        out[k] = String(v[k]);
      });
    return out;
  }
  function formToObject(entries) {
    var out = {};
    entries.forEach(function (pair) {
      var rawKey = pair[0],
        value = pair[1];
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
  function readBody(url, body) {
    var q = [];
    url.searchParams.forEach(function (v, k) {
      q.push([k, v]);
    });
    var out = formToObject(q);
    if (body == null) return out;
    try {
      if (typeof body === "string") {
        var s = body.trim();
        if (s.charAt(0) === "{") return Object.assign(out, JSON.parse(s));
        var e = [];
        new URLSearchParams(s).forEach(function (v, k) {
          e.push([k, v]);
        });
        return Object.assign(out, formToObject(e));
      }
      if (body instanceof FormData || body instanceof URLSearchParams) {
        var f = [];
        body.forEach(function (v, k) {
          f.push([k, v]);
        });
        return Object.assign(out, formToObject(f));
      }
    } catch (err) {
      /* malformed body: same as Shopify, treated as missing parameters */
    }
    return out;
  }
  function applyUpdates(cat, c, updates) {
    if (!updates || typeof updates !== "object") return;
    var keys = Object.keys(updates);
    if (Array.isArray(updates) || keys.every(function (k) { return /^\d+$/.test(k) && Number(k) < 1000; })) {
      list(updates).forEach(function (q, i) {
        if (c.lines[i]) c.lines[i].qty = Math.max(0, int(q, c.lines[i].qty));
      });
      c.lines = c.lines.filter(function (l) {
        return l.qty > 0;
      });
      return;
    }
    keys.forEach(function (ref) {
      var qty = int(updates[ref], 0);
      var line = c.lines.find(function (l) {
        return ref.indexOf(":") >= 0 ? lineKey(l) === ref : String(l.variantId) === ref;
      });
      if (line) line.qty = Math.max(0, qty);
      else if (ref.indexOf(":") < 0 && qty > 0 && cat.variants[ref]) addLine(c, Number(ref), qty, {});
    });
    dropEmpty(c);
  }

  function json(data, status) {
    return new Response(JSON.stringify(data), { status: status || 200, headers: { "content-type": "application/json; charset=utf-8" } });
  }
  function html(text, status) {
    return new Response(text, { status: status || 200, headers: { "content-type": "text/html; charset=utf-8" } });
  }
  function cartError(status, description, message) {
    return json({ status: status, message: message || "Cart Error", description: description }, status);
  }

  function sectionIds(body) {
    return (Array.isArray(body.sections) ? body.sections.map(String) : String(body.sections || "").split(","))
      .map(function (s) {
        return s.trim();
      })
      .filter(Boolean);
  }
  function withSections(payload, body) {
    var ids = sectionIds(body);
    if (!ids.length) return Promise.resolve(payload);
    var path = "/";
    try {
      path = stripBase(new URL(typeof body.sections_url === "string" ? body.sections_url : "/", location.href).pathname);
    } catch (e) {
      path = "/";
    }
    return renderSections(ids, path).then(function (s) {
      payload.sections = s;
      return payload;
    });
  }

  function cartEndpoint(action, url, rawBody) {
    return catalog().then(function (cat) {
      var c = loadCart(cat);
      var body = readBody(url, rawBody);
      var done = function (payload) {
        saveCart(c);
        return withSections(payload, body).then(function (p) {
          return json(p);
        });
      };
      switch (action) {
        case "get":
          return json(cartJson(cat, c));
        case "add": {
          var requested = body.items
            ? list(body.items)
            : body.id != null
              ? [{ id: body.id, quantity: body.quantity, properties: body.properties, selling_plan: body.selling_plan, parent_line_key: body.parent_line_key }]
              : [];
          if (!requested.length) return cartError(400, "Parameter Missing or Invalid: Required parameter missing or invalid: items", "Parameter Missing or Invalid");
          var added = [];
          for (var i = 0; i < requested.length; i++) {
            var it = requested[i];
            var id = int(it.id, -1);
            var v = cat.variants[id];
            if (!v) return cartError(404, "Cannot find variant");
            if (!v.available) return cartError(422, "The product '" + cat.products[v.handle].title + "' is already sold out.");
            var plan = it.selling_plan ? int(it.selling_plan, 0) || undefined : undefined;
            added.push(addLine(c, id, Math.max(1, int(it.quantity, 1)), strings(it.properties), plan, typeof it.parent_line_key === "string" ? it.parent_line_key : undefined));
          }
          var disc = totals(cat, c).discount;
          var items = added.map(function (l) {
            return itemJson(cat, l, disc);
          });
          return done(body.items ? { items: items } : Object.assign({}, items[0]));
        }
        case "change": {
          var quantity = int(body.quantity, NaN);
          var lineNo = body.line != null ? int(body.line, 0) : undefined;
          var props = body.properties ? strings(body.properties) : undefined;
          var sp = body.selling_plan === null || body.selling_plan === "" ? null : body.selling_plan ? int(body.selling_plan, 0) : undefined;
          if (isNaN(quantity) && !props && sp === undefined)
            return cartError(400, "Parameter Missing or Invalid: Required parameter missing or invalid: quantity", "Parameter Missing or Invalid");
          var line = findLine(c, { id: body.id, line: lineNo });
          if (!line) return cartError(400, "Cannot find line item to update");
          if (!isNaN(quantity)) line.qty = Math.max(0, quantity);
          if (props) line.properties = props;
          if (sp === null) delete line.sellingPlan;
          else if (sp) line.sellingPlan = sp;
          dropEmpty(c);
          if (typeof body.note === "string") c.note = body.note;
          return done(cartJson(cat, c));
        }
        case "update":
          if (typeof body.note === "string") c.note = body.note;
          if (body.attributes) c.attributes = Object.assign({}, c.attributes, strings(body.attributes));
          applyUpdates(cat, c, body.updates);
          return done(cartJson(cat, c));
        case "clear":
          c = Object.assign(emptyCart(), { token: c.token });
          return done(cartJson(cat, c));
      }
      return cartError(404, "Not found", "Not Found");
    });
  }

  /* ---------------------------------------------------------------- products */

  function productJsonShape(p) {
    var money = function (c) {
      return c == null ? null : (c / 100).toFixed(2);
    };
    var images = (p.images || []).map(function (src, i) {
      return { id: i + 1, position: i + 1, src: src, alt: null };
    });
    var featured = typeof p.featured_image === "string" ? p.featured_image : images[0] ? images[0].src : null;
    return {
      product: {
        id: p.id,
        title: p.title,
        handle: p.handle,
        vendor: p.vendor,
        product_type: p.type,
        body_html: p.description || "",
        tags: Array.isArray(p.tags) ? p.tags.join(", ") : "",
        variants: p.variants.map(function (v, i) {
          return { id: v.id, product_id: p.id, title: v.title, price: money(v.price), compare_at_price: money(v.compare_at_price), position: i + 1, sku: v.sku || null, available: v.available };
        }),
        images: images,
        image: featured ? { src: featured, alt: null } : null,
      },
    };
  }
  function productEndpoint(handle, asJson) {
    return productPayload(handle).then(function (p) {
      if (!p) return json({ status: 404, message: "Not Found", description: "Not Found" }, 404);
      return json(asJson ? productJsonShape(p) : p);
    });
  }
  function variantEndpoint(id) {
    return catalog().then(function (cat) {
      var v = cat.variants[id];
      if (!v) return json({ status: 404, message: "Not Found", description: "Not Found" }, 404);
      return productPayload(v.handle).then(function (p) {
        var pv = p && p.variants.find(function (x) {
          return x.id === Number(id);
        });
        return pv ? json(Object.assign({}, pv, { product_id: p.id })) : json({ status: 404, message: "Not Found" }, 404);
      });
    });
  }

  /* ---------------------------------------------------------------- Section Rendering API */

  var pageDocs = {};
  function pageDoc(path) {
    var clean = path.split(/[?#]/)[0] || "/";
    if (!/\/$/.test(clean)) clean += "/";
    if (!pageDocs[clean])
      pageDocs[clean] = origFetch(BASE + clean)
        .then(function (r) {
          return r.ok ? r.text() : "";
        })
        .then(function (t) {
          return new DOMParser().parseFromString(t, "text/html");
        })
        .catch(function () {
          return null;
        });
    return pageDocs[clean];
  }
  function findSection(doc, id) {
    if (!doc) return null;
    var type = id.split("__").pop();
    var el = doc.getElementById("shopify-section-" + id);
    if (!el) {
      var all = doc.querySelectorAll('[id^="shopify-section-"]');
      for (var i = 0; i < all.length; i++) {
        var sid = all[i].id.slice("shopify-section-".length);
        if (sid.split("__").pop() === type) {
          el = all[i];
          break;
        }
      }
    }
    return el ? el.outerHTML : null;
  }
  function renderSection(id, path) {
    return pageDoc(path).then(function (doc) {
      var found = findSection(doc, id);
      if (found != null || path === "/") return found;
      return pageDoc("/").then(function (home) {
        return findSection(home, id);
      });
    });
  }
  function renderSections(ids, path) {
    return Promise.all(
      ids.map(function (id) {
        return renderSection(id, path);
      }),
    ).then(function (htmls) {
      var out = {};
      ids.forEach(function (id, i) {
        out[id] = htmls[i];
      });
      return out;
    });
  }
  function sectionsEndpoint(url) {
    var path = stripBase(url.pathname);
    var many = url.searchParams.get("sections");
    if (many != null) {
      var ids = many.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      return renderSections(ids, path).then(function (o) {
        return json(o);
      });
    }
    return renderSection(url.searchParams.get("section_id") || "", path).then(function (h) {
      return h == null ? html("", 404) : html(h);
    });
  }

  /* ---------------------------------------------------------------- predictive search (port of src/lib/render/search.ts) */

  function norm(s) {
    return String(s).toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  }
  function matcher(q) {
    var terms = norm(q).split(" ").filter(Boolean);
    return function (text) {
      if (!terms.length) return false;
      var words = norm(text).split(" ");
      return terms.every(function (t, i) {
        return words.some(function (w) {
          return i === terms.length - 1 ? w.indexOf(t) === 0 : w === t || w.indexOf(t) === 0;
        });
      });
    };
  }
  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function predictive(url) {
    var q = url.searchParams.get("q") || "";
    var limit = int(url.searchParams.get("resources[limit]"), 4) || 4;
    var asJson = /\.json$/.test(url.pathname) && !url.searchParams.get("section_id");
    return searchIndex().then(function (idx) {
      var m = matcher(q);
      var prods = idx.products.filter(function (p) {
        return m(p.fields);
      });
      if (asJson) {
        return json({
          resources: {
            results: {
              products: prods.slice(0, limit).map(function (p) {
                return { handle: p.handle, url: BASE + "/products/" + p.handle, title: p.fields.split(" ").slice(0, 6).join(" ") };
              }),
              collections: [],
              pages: [],
              articles: [],
              queries: [],
            },
          },
        });
      }
      var ps = new URLSearchParams({ _psq: q, _psid: "bb5ee6d8d", _ss: "e" });
      var link = function (i) {
        return "?_pos=" + (i + 1) + "&" + ps.toString().replace(/\+/g, "%20");
      };
      var cols = idx.collections.filter(function (c) { return m(c.title); }).slice(0, limit);
      var pages = idx.pages.filter(function (p) { return m(p.title); }).slice(0, limit);
      var out = '<div id="shopify-section-predictive-search" class="shopify-section">';
      if (prods.length)
        out +=
          "<div data-type-products>" +
          prods
            .slice(0, limit)
            .map(function (p, i) {
              var card = p.card.split("__SECTION_ID__").join("predictive-search");
              card = card.split('href="' + BASE + "/products/" + p.handle + '"').join('href="' + BASE + "/products/" + p.handle + link(i) + '"');
              return idx.style + card + idx.script;
            })
            .join("") +
          "</div>";
      if (cols.length)
        out +=
          ' <div data-type-collections> <p class="h6 predictive__label">Collections:</p> <ul class="no-bullets">' +
          cols.map(function (c, i) { return ' <li> <a href="' + BASE + "/collections/" + c.handle + link(i) + '"> ' + esc(c.title) + " </a> </li>"; }).join("") +
          " </ul> </div>";
      if (pages.length)
        out +=
          ' <div data-type-pages> <p class="h6 predictive__label">Pages:</p> <ul class="no-bullets">' +
          pages.map(function (p, i) { return '<li> <a href="' + BASE + p.path + link(i) + '"> ' + esc(p.title) + " </a> </li>"; }).join("") +
          "</ul> </div>";
      return html(out + " </div>");
    });
  }

  /* ---------------------------------------------------------------- router */

  function route(method, url, body) {
    if (url.origin !== location.origin) return null;
    var p = stripBase(url.pathname);
    if (p === "/cart.js" || p === "/cart.json") return function () { return cartEndpoint("get", url, body); };
    var cart = p.match(/^\/cart\/(add|change|update|clear)(?:\.js|\.json)?$/);
    if (cart) return function () { return cartEndpoint(cart[1], url, body); };
    var prod = p.match(/^\/products\/([^/]+)\.(js|json)$/);
    if (prod) return function () { return productEndpoint(decode(prod[1]), prod[2] === "json"); };
    var variant = p.match(/^\/variants\/(\d+)\.js$/);
    if (variant) return function () { return variantEndpoint(variant[1]); };
    if (p.indexOf("/search/suggest") === 0) return function () { return predictive(url); };
    if (url.searchParams.has("section_id") || url.searchParams.has("sections")) return function () { return sectionsEndpoint(url); };
    return null;
  }

  window.fetch = function (input, init) {
    var raw = typeof input === "string" ? input : input && input.url ? input.url : String(input);
    var url;
    try {
      url = new URL(fixPath(raw), location.href);
    } catch (e) {
      return origFetch(input, init);
    }
    var method = ((init && init.method) || (input && input.method) || "GET").toUpperCase();
    var handler = route(method, url, init && init.body);
    if (handler) {
      return Promise.resolve()
        .then(handler)
        .catch(function (err) {
          console.warn("[portfolio-shim]", err);
          return json({ status: 500, message: "Error" }, 500);
        });
    }
    if (typeof input === "string") return origFetch(fixPath(input), init);
    return origFetch(input, init);
  };

  // jQuery / older scripts: the same endpoints through XMLHttpRequest
  var XO = XMLHttpRequest.prototype.open;
  var XS = XMLHttpRequest.prototype.send;
  var XH = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.open = function (method, rawUrl) {
    var args = Array.prototype.slice.call(arguments);
    this.__ks = null;
    try {
      var url = new URL(fixPath(String(rawUrl)), location.href);
      if (route(String(method).toUpperCase(), url, null)) this.__ks = { method: String(method).toUpperCase(), url: url };
      args[1] = fixPath(String(rawUrl));
    } catch (e) {
      /* leave as is */
    }
    return XO.apply(this, args);
  };
  XMLHttpRequest.prototype.setRequestHeader = function () {
    if (this.__ks) return;
    return XH.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function (body) {
    var xhr = this;
    if (!xhr.__ks) return XS.apply(xhr, arguments);
    var handler = route(xhr.__ks.method, xhr.__ks.url, body);
    Promise.resolve()
      .then(handler)
      .then(function (res) {
        return res.text().then(function (text) {
          var define = function (k, v) {
            Object.defineProperty(xhr, k, { configurable: true, get: function () { return v; } });
          };
          define("readyState", 4);
          define("status", res.status);
          define("statusText", res.status === 200 ? "OK" : "Error");
          define("responseText", text);
          define("response", xhr.responseType === "json" ? JSON.parse(text || "null") : text);
          define("responseURL", xhr.__ks.url.href);
          xhr.getResponseHeader = function (h) {
            return res.headers.get(h);
          };
          xhr.getAllResponseHeaders = function () {
            return "content-type: " + (res.headers.get("content-type") || "") + "\r\n";
          };
          ["readystatechange", "load", "loadend"].forEach(function (type) {
            var ev = new Event(type);
            if (typeof xhr["on" + type] === "function") xhr["on" + type](ev);
            xhr.dispatchEvent(ev);
          });
        });
      });
  };

  /* ---------------------------------------------------------------- checkout & forms disabled */

  function isCheckout(el) {
    return !!(el && el.closest && el.closest('[name="checkout"], [data-checkout], a[href*="/checkout"], .shopify-payment-button, [data-shopify="payment-button"]'));
  }
  window.addEventListener(
    "click",
    function (e) {
      if (!isCheckout(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      window.alert(PAYMENT_MSG);
    },
    true,
  );
  window.addEventListener(
    "submit",
    function (e) {
      var form = e.target;
      if (!form || form.tagName !== "FORM") return;
      var action = form.getAttribute("action") || "";
      var sameOrigin = true;
      var path = "/";
      try {
        var u = new URL(action || location.href, location.href);
        sameOrigin = u.origin === location.origin;
        path = stripBase(u.pathname);
      } catch (err) {
        sameOrigin = false;
      }
      var submitter = e.submitter;
      if ((submitter && submitter.name === "checkout") || /^\/checkout/.test(path)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        window.alert(PAYMENT_MSG);
        return;
      }
      var method = (form.getAttribute("method") || "get").toLowerCase();
      if (!sameOrigin || (method === "post" && !/^\/cart\/add/.test(path))) {
        // newsletter / contact / external subscribe forms, localization, cart page form: nothing is sent
        e.preventDefault();
        e.stopImmediatePropagation();
        window.alert(/^\/cart/.test(path) ? PAYMENT_MSG : FORM_MSG);
      }
    },
    true,
  );
  // an add-to-cart form no theme script handled (no AJAX): add through the shim, then show the cart page
  window.addEventListener("submit", function (e) {
    var form = e.target;
    if (!form || form.tagName !== "FORM" || e.defaultPrevented) return;
    var action = form.getAttribute("action") || "";
    if (!/\/cart\/add/.test(action)) return;
    e.preventDefault();
    window
      .fetch(BASE + "/cart/add.js", { method: "POST", body: new FormData(form) })
      .then(function () {
        location.href = BASE + "/cart/";
      });
  });
})();
