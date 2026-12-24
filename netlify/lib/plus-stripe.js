// Shared by plus-checkout, plus-manage and plus-webhook (Dec 24, 2026): talking to Stripe and Supabase for paid Thinkr+.
//
// Setup (once), in Netlify's environment variables:
//   STRIPE_PLUS_KEY   a Stripe secret key. Start with a test one. The live one should only have these permissions:
//                     write Checkout Sessions, Customer portal, Products, Prices and Webhook Endpoints; read Subscriptions, Customers and Events.
// That one key is the whole setup: products, prices, the cancel page and the webhook are made in Stripe the first time they're needed.
// While the key is a test key, only admins and people on the testers list can check out, and nothing is charged.
const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_KEY = "sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
const SITE = "https://thinkr.social";
const STRIPE_VERSION = "2026-12-16.endive";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// The three things for sale. The price is made in Stripe the first time it's needed and found by its lookup key after that.
const PRICES = {
  monthly: { lookup: "thinkr_plus_monthly_1499", product: "thinkr_plus", name: "Thinkr+", cents: 1499, interval: "month" },
  yearly: { lookup: "thinkr_plus_yearly_14999", product: "thinkr_plus", name: "Thinkr+", cents: 14999, interval: "year" },
  cram: { lookup: "thinkr_cram_pack_2999", product: "thinkr_cram_pack", name: "Thinkr cram pack", cents: 2999 },
};
const ABOUT = {
  thinkr_plus: "The whole Vault, every cram pack, Thinkr Arena and Thinky, for one student.",
  thinkr_cram_pack: "Every Thinkr guide and game for one class until 3 days after your test.",
};

const isLive = (key) => /^(sk|rk)_live_/.test(String(key || ""));
const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(body) });

// {a:{b:[{c:1}]}} -> a[b][0][c]=1, the form Stripe takes.
function form(obj, prefix, out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const name = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v, name, out); else out.append(name, String(v));
  }
  return out;
}

async function stripe(key, method, path, params, { f = fetch, idem } = {}) {
  const qs = params ? form(params).toString() : "";
  const res = await f(`https://api.stripe.com/v1/${path}${method === "GET" && qs ? "?" + qs : ""}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Stripe-Version": STRIPE_VERSION,
      ...(method === "GET" ? {} : { "Content-Type": "application/x-www-form-urlencoded" }), ...(idem ? { "Idempotency-Key": idem } : {}) },
    ...(method === "GET" ? {} : { body: qs }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(`Stripe ${res.status}: ${(body.error && (body.error.code || body.error.type)) || "error"}`); e.status = res.status; e.code = body.error && body.error.code; throw e; }
  return body;
}

// Finds a price by lookup key, or makes the product and price once. Same names in test and live mode.
async function priceId(key, which, opt = {}) {
  const p = PRICES[which];
  const found = await stripe(key, "GET", "prices", { "lookup_keys": [p.lookup], active: true, limit: 1 }, opt);
  if (found.data && found.data[0]) return found.data[0].id;
  try { await stripe(key, "POST", "products", { id: p.product, name: p.name, description: ABOUT[p.product] }, opt); }
  catch (e) { if (e.code !== "resource_already_exists") throw e; }
  const made = await stripe(key, "POST", "prices", { product: p.product, currency: "usd", unit_amount: p.cents, lookup_key: p.lookup,
    ...(p.interval ? { recurring: { interval: p.interval } } : {}) }, { ...opt, idem: `price-${p.lookup}` });
  return made.id;
}

// Makes sure Stripe tells plus-webhook about payments, before anyone can pay. Made once per Stripe mode.
const HOOK_URL = `${SITE}/.netlify/functions/plus-webhook`;
const EVENTS = ["checkout.session.completed", "checkout.session.async_payment_succeeded", "customer.subscription.created",
  "customer.subscription.updated", "customer.subscription.deleted", "charge.refunded", "charge.dispute.created"];
let hooked = "";
async function ensureWebhook(key, opt = {}) {
  if (hooked === key) return;
  const list = await stripe(key, "GET", "webhook_endpoints", { limit: 100 }, opt);
  const mine = (list.data || []).find((w) => w.url === HOOK_URL);
  if (!mine) await stripe(key, "POST", "webhook_endpoints", { url: HOOK_URL, enabled_events: EVENTS, description: "Thinkr+ and cram packs" }, opt);
  else if (mine.status !== "enabled" || EVENTS.some((e) => !(mine.enabled_events || []).includes(e)))
    await stripe(key, "POST", `webhook_endpoints/${mine.id}`, { enabled_events: EVENTS, disabled: false }, opt);
  hooked = key;
}

// The signed-in person, checked with Supabase. Returns {id, email, auth} or null.
async function whoIs(event, f = fetch) {
  const h = event.headers || {};
  const auth = String(h.authorization || h.Authorization || "");
  if (!/^Bearer [A-Za-z0-9._-]{20,}$/.test(auth)) return null;
  const r = await f(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, Authorization: auth } });
  if (!r.ok) return null;
  const u = await r.json();
  return u && UUID_RE.test(String(u.id || "")) ? { id: u.id, email: String(u.email || "").toLowerCase(), auth } : null;
}

// Calls a database function as the signed-in person (pass their Authorization header) or as the server.
async function rpc(name, args, { auth, service, f = fetch } = {}) {
  const r = await f(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: { "Content-Type": "application/json",
    apikey: service || SUPABASE_KEY, Authorization: service ? `Bearer ${service}` : auth }, body: JSON.stringify(args || {}) });
  if (!r.ok) throw new Error(`${name}: Supabase ${r.status}`);
  return r.json();
}

module.exports = { SITE, PRICES, STRIPE_VERSION, UUID_RE, isLive, json, form, stripe, priceId, ensureWebhook, whoIs, rpc };
