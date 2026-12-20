// Returns the amount a family owes and, when Stripe is connected, a payment URL.
// Called by the family page. The claim email uses the same helpers.
//
// The owner creates the Stripe prices. We do not create, edit, or delete catalog products.
//
// Env vars (Netlify, site settings). Leave a var empty until that price exists.
//   STRIPE_SECRET_KEY          lets the payment button charge the exact amount:
//                              $50 / $65 / $75 an hour plus the $5 fee, or $25 plus $5
//                              for homework help. A leftover balance uses the same key.
//                              This checkout is a one-time amount, not a new catalog product.
//   STRIPE_PRICE_HS            optional. $55 for one hour with a high school tutor ($50 + $5 fee)
//   STRIPE_PRICE_COLLEGE       optional. $70 for one hour with a college tutor
//   STRIPE_PRICE_GRAD          optional. $80 for one hour with a graduate tutor
//   STRIPE_PRICE_HW            optional. $30 for one homework help session ($25 + $5 fee)
//   STRIPE_PRICE_LOYAL_HS      $50 per hour, after 10 paid hours (optional; a payment link is built in)
//   STRIPE_PRICE_LOYAL_COLLEGE $65 per hour
//   STRIPE_PRICE_LOYAL_GRAD    $75 per hour
//   STRIPE_LINK_HS             optional payment link for $55, one hour, high school
//   STRIPE_LINK_COLLEGE        optional payment link for $70
//   STRIPE_LINK_GRAD           optional payment link for $80
//   STRIPE_LINK_HW             optional payment link for $30 homework help
//   STRIPE_LINK_LOYAL_HS
//   STRIPE_LINK_LOYAL_COLLEGE
//   STRIPE_LINK_LOYAL_GRAD
//   STRIPE_LINK_PKG_HS_5       optional overrides for the existing 5 / 10 / 20 session links
//   STRIPE_LINK_PKG_HS_10
//   STRIPE_LINK_PKG_HS_20
//   STRIPE_LINK_PKG_COLLEGE_5  (and _10, _20)
//   STRIPE_LINK_PKG_GRAD_5     (and _10, _20)
//
// Also needs SUPABASE_SERVICE_ROLE_KEY, same as the other family emails.

const { quoteByToken } = require("../lib/booking-quote");
const { paymentUrl } = require("../lib/checkout");
const { money, priceLines } = require("../lib/pricing");

const json = (statusCode, body) => ({
  statusCode,
  headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  body: JSON.stringify(body),
});

async function buildPay(token, env, fetchFn) {
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service) return { error: "Payment lookup is not connected yet.", status: 500 };
  const loaded = await quoteByToken(token, service, fetchFn);
  if (!loaded || !loaded.row) return { error: "We couldn't find this booking.", status: 404 };
  if (loaded.row.status !== "matched" || !loaded.quote) {
    return {
      status: 200,
      body: {
        ready: false,
        status: loaded.row.status,
        message: "Nothing is charged yet. We email you a payment link after a tutor accepts.",
      },
    };
  }
  const q = loaded.quote;
  const pay = await paymentUrl(env, q, loaded.row.family_token);
  return {
    status: 200,
    body: {
      ready: true,
      level: q.levelName,
      level_phrase: q.levelPhrase,
      homework: q.homework,
      total_cents: q.total,
      paid_cents: q.paid,
      due_cents: q.due,
      total: money(q.total),
      paid: money(q.paid),
      due: money(q.due),
      when: q.when,
      lines: priceLines(q),
      url: pay.url || "",
      note: pay.note || "",
      family_url: pay.familyUrl,
    },
  };
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Use POST." });
  let token = "";
  try { token = JSON.parse(event.body || "{}").token; } catch (_) {}
  try {
    const out = await buildPay(token, process.env, fetch);
    if (out.error) return json(out.status || 500, { error: out.error });
    return json(out.status || 200, out.body);
  } catch (err) {
    console.log("pay-link:", err && err.message);
    return json(500, { error: "The payment link didn't load. Reload the page in a minute." });
  }
};

exports.buildPay = buildPay;
