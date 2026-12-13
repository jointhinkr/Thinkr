// Returns the amount a family owes and, when Stripe is connected, a payment URL.
// Called by the family page. The claim email uses the same helpers.
//
// The owner creates the Stripe prices. We do not create, edit, or delete catalog products.
//
// Env vars (Netlify, site settings). Leave a var empty until that price exists.
//   STRIPE_SECRET_KEY          optional. Turns a price id into a Checkout link, and
//                              lets a family pay a leftover balance (they paid less than
//                              the claiming tutor's rate). A balance checkout is a one-time
//                              amount, not a new product in the price list.
//   STRIPE_PRICE_HS            $55 per hour, high school tutor
//   STRIPE_PRICE_COLLEGE       $70 per hour, college tutor
//   STRIPE_PRICE_GRAD          $80 per hour, graduate tutor
//   STRIPE_PRICE_LOYAL_HS      $50 per hour, after 10 paid hours (optional; a payment link is built in)
//   STRIPE_PRICE_LOYAL_COLLEGE $65 per hour
//   STRIPE_PRICE_LOYAL_GRAD    $75 per hour
//   STRIPE_PRICE_HW_HS         $27.50 each ( $25 plus the $2.50 fee )
//   STRIPE_PRICE_HW_COLLEGE    $35.00 each ( $32.50 plus the $2.50 fee )
//   STRIPE_PRICE_HW_GRAD       $40.00 each ( $37.50 plus the $2.50 fee )
//   STRIPE_LINK_HS             payment link instead of a price id, same amounts
//   STRIPE_LINK_COLLEGE
//   STRIPE_LINK_GRAD
//   STRIPE_LINK_LOYAL_HS
//   STRIPE_LINK_LOYAL_COLLEGE
//   STRIPE_LINK_LOYAL_GRAD
//   STRIPE_LINK_HW_HS
//   STRIPE_LINK_HW_COLLEGE
//   STRIPE_LINK_HW_GRAD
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
