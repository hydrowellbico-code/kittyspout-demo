/*
 * KittySpout SAV chat: bubble + panel, shared by the Next.js clone and the Shopify demo theme.
 * Talks to /api/sav-chat (src/app/api/sav-chat/route.ts). Endpoint: window.KS_SAV_ENDPOINT, or the script tag's
 * data-endpoint, or "/api/sav-chat". Conversation kept in sessionStorage. Proactive nudge once per session:
 * 20 s on the FAQ, a product page scrolled past 60 %, or exit intent on desktop.
 */
(function () {
  "use strict";
  if (window.__ksSavChat) return;
  window.__ksSavChat = true;

  var script = document.currentScript;
  var ENDPOINT = window.KS_SAV_ENDPOINT || (script && script.getAttribute("data-endpoint")) || "/api/sav-chat";
  var ACCENT = "#DD9933";
  var KEY = "ks_sav_";
  var GREETING = "Hallo! 👋 Ich bin der KittySpout-Kundenservice. Wie kann ich Ihnen helfen?";
  var NUDGE = "Haben Sie eine Frage? Ich helfe Ihnen gerne!";
  var CHIPS = ["Welcher Brunnen passt zu meiner Katze?", "Wie lange dauert der Versand?", "Wie oft muss ich den Filter wechseln?", "Rückgabe & Garantie"];

  function load(k, d) { try { var v = sessionStorage.getItem(KEY + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function save(k, v) { try { sessionStorage.setItem(KEY + k, JSON.stringify(v)); } catch (e) {} }

  var state = { messages: load("messages", []), open: load("open", false), busy: false };

  var CSS =
    ":host{all:initial}" +
    "*{box-sizing:border-box;font-family:Poppins,system-ui,-apple-system,'Segoe UI',sans-serif}" +
    ".launcher{position:fixed;right:20px;bottom:20px;width:60px;height:60px;border-radius:50%;border:0;background:" + ACCENT + ";color:#fff;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.22);display:flex;align-items:center;justify-content:center;transition:transform .2s;z-index:2147483000}" +
    ".launcher:hover{transform:scale(1.06)}.launcher svg{width:28px;height:28px}" +
    ".nudge{position:fixed;right:20px;bottom:92px;max-width:260px;background:#fff;color:#222;border-radius:16px 16px 4px 16px;padding:12px 34px 12px 14px;font-size:14px;line-height:1.4;box-shadow:0 8px 28px rgba(0,0,0,.18);cursor:pointer;z-index:2147483000;animation:pop .35s ease-out}" +
    ".nudge b{color:" + ACCENT + "}.nudge .x{position:absolute;top:6px;right:8px;border:0;background:none;font-size:18px;line-height:1;color:#888;cursor:pointer;padding:2px}" +
    "@keyframes pop{from{opacity:0;transform:translateY(10px) scale(.96)}to{opacity:1;transform:none}}" +
    ".panel{position:fixed;right:20px;bottom:92px;width:370px;height:min(600px,calc(100vh - 120px));background:#fff;border-radius:18px;box-shadow:0 12px 40px rgba(0,0,0,.25);display:flex;flex-direction:column;overflow:hidden;z-index:2147483001;animation:pop .25s ease-out}" +
    ".head{background:" + ACCENT + ";color:#fff;padding:14px 16px;display:flex;align-items:center;gap:10px}" +
    ".head .av{width:36px;height:36px;border-radius:50%;background:rgba(255,255,255,.25);display:flex;align-items:center;justify-content:center;font-size:20px}" +
    ".head .t{flex:1}.head .n{font-weight:700;font-size:15px}.head .s{font-size:12px;opacity:.9}" +
    ".head .close{border:0;background:none;color:#fff;font-size:26px;line-height:1;cursor:pointer;padding:0 4px}" +
    ".log{flex:1;overflow-y:auto;padding:14px;background:#faf7f2;display:flex;flex-direction:column;gap:10px}" +
    ".msg{max-width:85%;padding:10px 13px;border-radius:16px;font-size:14px;line-height:1.45;white-space:pre-wrap;word-wrap:break-word}" +
    ".bot{background:#fff;color:#222;border-bottom-left-radius:4px;align-self:flex-start;box-shadow:0 1px 2px rgba(0,0,0,.06)}" +
    ".user{background:" + ACCENT + ";color:#fff;border-bottom-right-radius:4px;align-self:flex-end}" +
    ".msg a{color:inherit;text-decoration:underline}.msg ul{margin:4px 0;padding-left:18px;white-space:normal}" +
    ".err{background:#fdecea;color:#8a1c12}" +
    ".typing{display:flex;gap:4px;align-items:center}.typing i{width:7px;height:7px;border-radius:50%;background:#bbb;animation:b 1s infinite}.typing i:nth-child(2){animation-delay:.15s}.typing i:nth-child(3){animation-delay:.3s}" +
    "@keyframes b{0%,60%,100%{opacity:.3;transform:none}30%{opacity:1;transform:translateY(-3px)}}" +
    ".chips{display:flex;flex-wrap:wrap;gap:6px}.chip{border:1px solid " + ACCENT + ";color:#a8701f;background:#fff;border-radius:999px;padding:6px 11px;font-size:13px;cursor:pointer}.chip:hover{background:#fff4e5}" +
    ".cards{display:flex;flex-direction:column;gap:8px;align-self:stretch}" +
    ".card{display:flex;gap:10px;background:#fff;border-radius:12px;padding:8px;box-shadow:0 1px 3px rgba(0,0,0,.08);align-items:center}" +
    ".card img{width:64px;height:64px;object-fit:contain;border-radius:8px;background:#f5f5f5;flex:none}" +
    ".card .i{flex:1;min-width:0}.card a.ti{display:block;font-size:13px;font-weight:600;color:#222;text-decoration:none;line-height:1.3}" +
    ".card .v{font-size:12px;color:#777}.card .p{font-size:14px;font-weight:700;color:#d1442f;margin-top:2px}.card .p s{color:#999;font-weight:400;font-size:12px;margin-left:5px}" +
    ".card button{margin-top:6px;border:0;background:" + ACCENT + ";color:#fff;border-radius:999px;padding:7px 12px;font-size:12px;font-weight:700;cursor:pointer;width:100%}.card button:disabled{opacity:.6;cursor:default}" +
    "form{display:flex;gap:8px;padding:10px;border-top:1px solid #eee;background:#fff}" +
    "textarea{flex:1;resize:none;border:1px solid #ddd;border-radius:20px;padding:10px 14px;font-size:15px;line-height:1.35;max-height:96px;outline:none;color:#222;background:#fff}textarea:focus{border-color:" + ACCENT + "}" +
    "form button{width:42px;height:42px;border-radius:50%;border:0;background:" + ACCENT + ";color:#fff;cursor:pointer;flex:none;display:flex;align-items:center;justify-content:center}form button:disabled{opacity:.5}" +
    ".foot{font-size:10px;color:#aaa;text-align:center;padding:0 0 6px;background:#fff}" +
    "@media (max-width:480px){.panel{right:0;left:0;bottom:0;width:100%;height:100%;height:100dvh;border-radius:0}.launcher{right:14px;bottom:14px;width:54px;height:54px}.nudge{right:14px;bottom:80px}.launcher.is-open{display:none}}";

  var ICON_CHAT = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3C6.5 3 2 6.6 2 11c0 2.4 1.3 4.5 3.4 6L4.6 21l4.3-2.3c1 .3 2 .4 3.1.4 5.5 0 10-3.6 10-8S17.5 3 12 3z"/></svg>';
  var ICON_SEND = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M3 20.5 21 12 3 3.5l.01 6.6L15 12 3.01 13.9z"/></svg>';

  var host, root, launcher, panel, log, input, sendBtn, nudgeEl;

  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  // tiny formatter: **bold**, "- " lists, site links (/pages/…, /products/…) and https links
  function fmt(text) {
    var lines = esc(text).split("\n"), out = "", inList = false;
    lines.forEach(function (l) {
      var m = /^\s*[-•*] (.*)$/.exec(l);
      if (m) { if (!inList) { out += "<ul>"; inList = true; } out += "<li>" + m[1] + "</li>"; return; }
      if (inList) { out += "</ul>"; inList = false; }
      out += l + "\n";
    });
    if (inList) out += "</ul>";
    return out
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/(^|[\s(])(\/(?:pages|products|collections)\/[\w\-%.™]+)/g, '$1<a href="$2">$2</a>')
      .replace(/(^|[\s(])(https:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>')
      .replace(/\n+$/, "");
  }
  function euro(n) { return Number(n).toFixed(2).replace(".", ",") + " €"; }

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  function build() {
    host = document.createElement("div");
    host.id = "ks-sav-chat";
    root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;
    var style = document.createElement("style");
    style.textContent = CSS;
    root.appendChild(style);
    launcher = el("button", "launcher", ICON_CHAT);
    launcher.setAttribute("aria-label", "Kundenservice-Chat öffnen");
    launcher.addEventListener("click", function () { setOpen(!state.open); });
    root.appendChild(launcher);
    document.body.appendChild(host);
    if (state.open) setOpen(true);
  }

  function buildPanel() {
    panel = el("div", "panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "KittySpout Kundenservice");
    var head = el("div", "head", '<div class="av">🐱</div><div class="t"><div class="n">KittySpout Kundenservice</div><div class="s">Antwortet sofort · 24/7</div></div>');
    var close = el("button", "close", "&times;");
    close.setAttribute("aria-label", "Chat schließen");
    close.addEventListener("click", function () { setOpen(false); });
    head.appendChild(close);
    log = el("div", "log");
    log.setAttribute("aria-live", "polite");
    var form = el("form");
    input = el("textarea");
    input.rows = 1;
    input.maxLength = 1000;
    input.placeholder = "Ihre Frage …";
    input.setAttribute("aria-label", "Ihre Nachricht");
    sendBtn = el("button", null, ICON_SEND);
    sendBtn.type = "submit";
    sendBtn.setAttribute("aria-label", "Senden");
    form.appendChild(input);
    form.appendChild(sendBtn);
    form.addEventListener("submit", function (e) { e.preventDefault(); send(input.value); });
    input.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(input.value); } });
    input.addEventListener("input", function () { input.style.height = "auto"; input.style.height = Math.min(input.scrollHeight, 96) + "px"; });
    panel.appendChild(head);
    panel.appendChild(log);
    panel.appendChild(form);
    panel.appendChild(el("div", "foot", "KI-Assistent · Antworten können Fehler enthalten"));
    root.appendChild(panel);
    render();
  }

  function setOpen(open) {
    state.open = open;
    save("open", open);
    hideNudge();
    launcher.classList.toggle("is-open", open);
    if (open) {
      save("nudged", true);
      if (!panel) buildPanel();
      panel.style.display = "flex";
      launcher.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor" aria-hidden="true"><path d="M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"/></svg>';
      setTimeout(function () { if (window.matchMedia("(min-width:481px)").matches) input.focus(); }, 50);
    } else {
      if (panel) panel.style.display = "none";
      launcher.innerHTML = ICON_CHAT;
    }
  }

  function bubble(m) {
    var b = el("div", "msg " + (m.role === "user" ? "user" : "bot") + (m.error ? " err" : ""));
    b.innerHTML = m.role === "user" ? esc(m.content) : fmt(m.content);
    return b;
  }

  function cardsEl(products) {
    var wrap = el("div", "cards");
    products.forEach(function (p) {
      var c = el("div", "card");
      var img = el("img");
      img.src = p.image;
      img.alt = p.title;
      img.loading = "lazy";
      var info = el("div", "i");
      info.innerHTML =
        '<a class="ti" href="' + esc(p.url) + '">' + esc(p.title) + "</a>" +
        (p.variantTitle ? '<div class="v">' + esc(p.variantTitle) + "</div>" : "") +
        '<div class="p">' + euro(p.price) + (p.compareAtPrice ? "<s>" + euro(p.compareAtPrice) + "</s>" : "") + "</div>";
      var btn = el("button", null, "In den Warenkorb");
      btn.type = "button";
      btn.addEventListener("click", function () { addToCart(p, btn); });
      info.appendChild(btn);
      c.appendChild(img);
      c.appendChild(info);
      wrap.appendChild(c);
    });
    return wrap;
  }

  function render() {
    if (!log) return;
    log.innerHTML = "";
    log.appendChild(bubble({ role: "assistant", content: GREETING }));
    if (!state.messages.length) {
      var chips = el("div", "chips");
      CHIPS.forEach(function (q) {
        var c = el("button", "chip", esc(q));
        c.type = "button";
        c.addEventListener("click", function () { send(q); });
        chips.appendChild(c);
      });
      log.appendChild(chips);
    }
    state.messages.forEach(function (m) {
      if (m.content) log.appendChild(bubble(m));
      if (m.products && m.products.length) log.appendChild(cardsEl(m.products));
    });
    if (state.busy) log.appendChild(el("div", "msg bot typing", "<i></i><i></i><i></i>"));
    log.scrollTop = log.scrollHeight;
    if (sendBtn) sendBtn.disabled = state.busy;
  }

  function send(text) {
    text = String(text || "").trim().slice(0, 1000);
    if (!text || state.busy) return;
    input.value = "";
    input.style.height = "auto";
    state.messages.push({ role: "user", content: text });
    state.busy = true;
    save("messages", state.messages);
    render();
    var history = state.messages
      .filter(function (m) { return !m.error && m.content; })
      .slice(-20)
      .map(function (m) { return { role: m.role, content: m.content }; });
    fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: history, page: { path: location.pathname, title: document.title.slice(0, 200) } }),
    })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) { j.__status = r.status; return j; });
      })
      .then(function (j) {
        if (j.__status !== 200 || (!j.reply && !(j.products && j.products.length))) {
          var msg = j.__status === 429
            ? "Sie haben gerade sehr viele Nachrichten gesendet. Bitte warten Sie einen Moment und versuchen Sie es dann erneut."
            : "Entschuldigung, der Chat ist gerade nicht erreichbar. Bitte versuchen Sie es in ein paar Minuten erneut.";
          state.messages.push({ role: "assistant", content: msg, error: true });
        } else {
          state.messages.push({ role: "assistant", content: j.reply || "", products: j.products || [] });
        }
      })
      .catch(function () {
        state.messages.push({ role: "assistant", content: "Entschuldigung, keine Verbindung zum Chat. Bitte prüfen Sie Ihre Internetverbindung und versuchen Sie es erneut.", error: true });
      })
      .then(function () {
        state.busy = false;
        save("messages", state.messages.slice(-40));
        render();
      });
  }

  function addToCart(p, btn) {
    btn.disabled = true;
    btn.textContent = "Wird hinzugefügt …";
    fetch("/cart/add.js", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Requested-With": "XMLHttpRequest" },
      body: JSON.stringify({ id: p.variantId, quantity: 1 }),
    })
      .then(function (r) { if (!r.ok) throw new Error("cart " + r.status); return r.json(); })
      .then(function () {
        btn.textContent = "Weiter zur Kasse …";
        try { document.dispatchEvent(new CustomEvent("cart:updated", { detail: {} })); } catch (e) {}
        if (typeof window.KS_checkout === "function") window.KS_checkout();
        else location.href = "/checkout";
      })
      .catch(function () { location.href = p.url; });
  }

  // ------------------------------------------------------------------ proactive nudge (once per session)
  function showNudge() {
    if (state.open || load("nudged", false) || nudgeEl) return;
    save("nudged", true);
    nudgeEl = el("div", "nudge", "<b>" + esc(NUDGE.split("?")[0]) + "?</b><br>" + esc(NUDGE.split("?")[1].trim()));
    nudgeEl.setAttribute("role", "button");
    var x = el("button", "x", "&times;");
    x.setAttribute("aria-label", "Schließen");
    x.addEventListener("click", function (e) { e.stopPropagation(); hideNudge(); });
    nudgeEl.appendChild(x);
    nudgeEl.addEventListener("click", function () { setOpen(true); });
    root.appendChild(nudgeEl);
  }
  function hideNudge() { if (nudgeEl) { nudgeEl.remove(); nudgeEl = null; } }

  function watch() {
    if (load("nudged", false)) return;
    var path = location.pathname;
    var start = Date.now();
    if (/^\/pages\/faqs?\b/.test(path)) setTimeout(showNudge, 20000);
    if (/^\/products\//.test(path)) {
      var onScroll = function () {
        var doc = document.documentElement;
        var max = doc.scrollHeight - window.innerHeight;
        if (max > 0 && window.scrollY / max > 0.6) { window.removeEventListener("scroll", onScroll); showNudge(); }
      };
      window.addEventListener("scroll", onScroll, { passive: true });
    }
    if (window.matchMedia("(hover:hover) and (pointer:fine)").matches) {
      document.addEventListener("mouseout", function (e) {
        if (!e.relatedTarget && e.clientY <= 0 && Date.now() - start > 8000) showNudge();
      });
    }
  }

  function init() { build(); watch(); }
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", init) : init();
})();
