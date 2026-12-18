import "./chunk-G3PMV62Z.js";

// node_modules/.pnpm/@nimiplatform+app-shell@fil_d477736e4825377f9af05e0ea760dab3/node_modules/@nimiplatform/app-shell/dist/index.js
var R = "NIMI_CONNECTION_REQUIRED";
function E(e) {
  return !!(e && typeof e == "object" && e.ok === false && e.reasonCode === R);
}
function g(e) {
  return !!(e && (e.ready ?? /^(?:local|cloud|external)-configured$/u.test(e.posture)));
}
function N(e) {
  const t = e ?? (typeof document < "u" ? document : null);
  return t ? t.querySelector("nimi-shell") : null;
}
function A(e = {}) {
  const { root: t, timeoutMs: n = 15e3, signal: i } = e, l = () => (i == null ? void 0 : i.reason) ?? new DOMException("Aborted", "AbortError");
  if (i == null ? void 0 : i.aborted) return Promise.reject(l());
  const c = N(t);
  if (c == null ? void 0 : c.ready) return Promise.resolve(c);
  if (typeof document > "u") return Promise.reject(new Error("DOM unavailable"));
  const s = t ?? document, o = s === document ? document.documentElement : s;
  return new Promise((f, S) => {
    let d = false, u = null, h;
    const a = (m) => {
      d || (d = true, u == null ? void 0 : u.disconnect(), o.removeEventListener("nimi:ready", r), clearTimeout(h), i == null ? void 0 : i.removeEventListener("abort", p), m());
    }, p = () => a(() => S(l())), r = () => {
      const m = N(s);
      (m == null ? void 0 : m.ready) && a(() => f(m));
    };
    o.addEventListener("nimi:ready", r), i == null ? void 0 : i.addEventListener("abort", p, { once: true }), n > 0 && Number.isFinite(n) && (h = setTimeout(() => a(() => S(new Error("Shell timeout"))), n)), typeof MutationObserver == "function" && o && (u = new MutationObserver(r), u.observe(o, { childList: true, subtree: true })), r();
  });
}
async function b(e = {}) {
  var _a, _b, _c, _d;
  if ((_a = e.signal) == null ? void 0 : _a.aborted) throw e.signal.reason ?? new DOMException("Aborted", "AbortError");
  const t = ((_b = e.slotId) == null ? void 0 : _b.trim()) || void 0, n = () => ({ ok: false, reason: "shell-unavailable", reasonCode: R, prompted: false, ...t ? { slotId: t } : {} });
  let i = N(e.root);
  if (!(i == null ? void 0 : i.ready)) try {
    i = await A({ root: e.root, timeoutMs: e.timeoutMs, signal: e.signal });
  } catch (l) {
    if ((_c = e.signal) == null ? void 0 : _c.aborted) throw l;
    return n();
  }
  return t && ((_d = i.scope) == null ? void 0 : _d.features.modelSettings) && !g(i.getSlotState(t)) && typeof i.refreshSlot == "function" && await i.refreshSlot(t, e.signal), typeof i.requireRuntime == "function" ? i.requireRuntime(e) : n();
}
export {
  R as NIMI_CONNECTION_REQUIRED_REASON_CODE,
  N as getNimiShell,
  E as isNimiConnectionRequiredResult,
  g as isNimiSlotReady,
  b as requireNimiRuntime,
  A as waitForNimiShell
};
//# sourceMappingURL=@nimiplatform_app-shell.js.map
