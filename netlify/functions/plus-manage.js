// "Manage or cancel" on the Thinkr+ page (Dec 24, 2026). Opens Stripe's own page, where a member can cancel, change their card
// and see receipts. Cancelling keeps Thinkr+ through the time already paid for.
const { SITE, isLive, json, stripe, whoIs, rpc } = require("../lib/plus-stripe");

async function config(key, f) {
  const list = await stripe(key, "GET", "billing_portal/configurations", { active: true, limit: 100 }, { f });
  const mine = (list.data || []).find((c) => c.metadata && c.metadata.thinkr === "plus-1");
  if (mine) return mine.id;
  const made = await stripe(key, "POST", "billing_portal/configurations", {
    business_profile: { headline: "Your Thinkr+ membership", privacy_policy_url: `${SITE}/terms/#privacy`, terms_of_service_url: `${SITE}/terms/#plus` },
    features: { invoice_history: { enabled: true }, payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: "at_period_end" } },
    metadata: { thinkr: "plus-1" },
  }, { f, idem: "portal-plus-1" });
  return made.id;
}

async function handler(event, { env = process.env, f = fetch } = {}) {
  if (event.httpMethod !== "POST") return json(405, { ok: false, error: "Use POST." });
  const key = env.STRIPE_PLUS_KEY, service = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !service) return json(503, { ok: false, error: "This isn't set up yet. Email us at jointhinkr@gmail.com and we'll take care of it." });
  try {
    const me = await whoIs(event, f);
    if (!me) return json(401, { ok: false, error: "Please log in again." });
    const customer = await rpc("thinkr_plus_customer", { p_uid: me.id, p_live: isLive(key) }, { service, f });
    if (!customer) return json(404, { ok: false, error: "We didn't find a paid membership on this account." });
    const s = await stripe(key, "POST", "billing_portal/sessions", { customer, configuration: await config(key, f), return_url: `${SITE}/#plus` }, { f });
    return json(200, { ok: true, url: s.url });
  } catch (e) {
    console.log("Thinkr+ manage failed:", e.message);
    return json(502, { ok: false, error: "That page didn't open. Try again, or email us at jointhinkr@gmail.com to cancel." });
  }
}
exports.handler = (event) => handler(event);
exports._handler = handler;
