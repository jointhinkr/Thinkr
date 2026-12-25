// Opens a Stripe payment page for Thinkr+ or a cram pack (Dec 24, 2026). The page posts { kind: "plus", plan: "monthly" | "yearly" }
// or { kind: "cram", class: <id>, test_date: "YYYY-MM-DD" } with the person's own sign-in. The database decides whether they can buy
// (thinkr_plus_can_buy). Prices live here on the server, never in the page. Access opens from plus-webhook, not from this file.
const { SITE, UUID_RE, isLive, json, stripe, priceId, ensureWebhook, whoIs, rpc } = require("../lib/plus-stripe");

const ET = { timeZone: "America/New_York", month: "long", day: "numeric" };

// The payment page we ask Stripe for. plus-test uses it too, so the tests try the same page people get.
function sessionFor({ kind, plan, cls, date, me, price, can }) {
  const meta = { thinkr: kind, user_id: me.id, ...(kind === "cram" ? { class: cls, test_date: date } : { plan }) };
  const until = kind === "cram" ? new Date(Date.parse(can.expires_at) - 1000).toLocaleDateString("en-US", ET) : "";
  return {
    mode: kind === "cram" ? "payment" : "subscription",
    line_items: [{ price, quantity: 1 }],
    client_reference_id: `plus_${me.id}`,
    customer_email: me.email || undefined,
    metadata: meta,
    allow_promotion_codes: true,
    integration_identifier: "thinkr-plus-qmzvtkra",
    success_url: `${SITE}/?paid=${kind}#plus`,
    cancel_url: `${SITE}/?paid=no#plus`,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    ...(kind === "cram"
      ? { payment_intent_data: { description: `${can.class_name} cram pack, test ${date}`, metadata: meta },
          custom_text: { submit: { message: `This opens everything for ${can.class_name} through ${until}. It's one payment and doesn't renew.` } } }
      : { subscription_data: { metadata: meta },
          custom_text: { submit: { message: `Thinkr+ renews every ${plan === "yearly" ? "year" : "month"} until you cancel. Cancel any time on the Thinkr+ page, and you keep it through the time you paid for.` } } }),
  };
}

async function handler(event, { env = process.env, f = fetch } = {}) {
  if (event.httpMethod !== "POST") return json(405, { ok: false, error: "Use POST." });
  const key = env.STRIPE_PLUS_KEY;
  if (!key) return json(503, { ok: false, error: "Thinkr+ isn't open yet." });
  let b; try { b = JSON.parse(event.body || "{}"); } catch (_) { return json(400, { ok: false, error: "That didn't go through. Try again." }); }
  const kind = b.kind === "cram" ? "cram" : "plus", plan = b.plan === "yearly" ? "yearly" : "monthly";
  const cls = kind === "cram" && UUID_RE.test(String(b.class || "")) ? b.class : null;
  const date = kind === "cram" && /^\d{4}-\d\d-\d\d$/.test(String(b.test_date || "")) && !isNaN(Date.parse(b.test_date)) ? b.test_date : null;
  if (b.adult !== true) return json(400, { ok: false, error: "Please check the box about who is paying." });
  try {
    const me = await whoIs(event, f);
    if (!me) return json(401, { ok: false, error: "Please log in again." });
    const can = await rpc("thinkr_plus_can_buy", { p_kind: kind, p_class: cls, p_test_date: date, p_live: isLive(key) }, { auth: me.auth, f });
    if (!can || !can.ok) return json(409, { ok: false, error: (can && can.error) || "That didn't go through. Try again." });

    await ensureWebhook(key, { f });
    const price = await priceId(key, kind === "cram" ? "cram" : plan, { f });
    const s = await stripe(key, "POST", "checkout/sessions", sessionFor({ kind, plan, cls, date, me, price, can }), { f });
    return json(200, { ok: true, url: s.url });
  } catch (e) {
    console.log("Thinkr+ checkout failed:", e.message);
    return json(502, { ok: false, error: "The payment page didn't open. Try again in a minute." });
  }
}
exports.handler = (event) => handler(event);
exports._handler = handler;
exports.sessionFor = sessionFor;
