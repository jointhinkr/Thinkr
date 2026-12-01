// Opens a Stripe checkout for a family's session with the exact total: the hourly rate
// times the hours Thinkr confirmed. The family page calls this when a parent taps Pay.
// The request's private token goes to Stripe as client_reference_id, so stripe-webhook.js
// records the payment on the right session, the same way it does for the payment links.
//
// Setup (once): in Netlify, add the environment variable STRIPE_SECRET_KEY. Best is a Stripe
// restricted key (starts with rk_live_) with Write access to Checkout Sessions, Products and Prices.
// Until it is set, the family page falls back to the plain Stripe payment links.

const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFubmpqdnh4cGZreHF6em53bGN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEwNDU1NzMsImV4cCI6MjA5NjYyMTU3M30.UZ_K_WFRf5ceplC1k6CqDJiY2zFpxVwKMbi9G2cTDAM";
const LABEL = {
  hs: "High school tutor, one-on-one",
  college: "College tutor, one-on-one",
  grad: "Graduate tutor, one-on-one",
  group: "Small group, per student",
  class: "Class, per student",
};
const json = (code, body) => ({ statusCode: code, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const lenText = (m) => (m % 60 ? m + " minutes" : m === 60 ? "1 hour" : m / 60 + " hours");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "POST only" });
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return json(503, { error: "Checkout is not set up yet." });
  let token = "";
  try { token = String(JSON.parse(event.body || "{}").token || ""); } catch (_) {}
  if (!/^[0-9a-f]{48}$/.test(token)) return json(400, { error: "Bad link." });

  try {
    const vr = await fetch(`${SUPABASE_URL}/rest/v1/rpc/portal_family_view`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_token: token }),
    });
    const v = vr.ok ? await vr.json() : null;
    if (!v || v.status !== "matched" || !v.hourly_cents || !LABEL[v.price_key]) return json(400, { error: "This session isn't ready to pay yet." });

    const mins = Number(v.session_minutes) || 60;
    const whole = mins % 60 === 0;
    const qty = whole ? mins / 60 : 1;
    const unit = whole ? v.hourly_cents : Math.round((v.hourly_cents * mins) / 60);
    const classes = [v.course, v.second_course].filter(Boolean).join(" and ");
    const name = `Thinkr tutoring: ${classes}`.slice(0, 200);
    const desc = `${LABEL[v.price_key]}. ${lenText(mins)}${whole && qty > 1 ? ", one item per hour" : ""}.`;
    const page = `https://thinkr.social/family/#${token}`;

    const f = new URLSearchParams();
    f.set("mode", "payment");
    f.set("client_reference_id", token);
    f.set("success_url", page);
    f.set("cancel_url", page);
    f.set("line_items[0][quantity]", String(qty));
    f.set("line_items[0][price_data][currency]", "usd");
    f.set("line_items[0][price_data][unit_amount]", String(unit));
    f.set("line_items[0][price_data][product_data][name]", name);
    f.set("line_items[0][price_data][product_data][description]", desc);
    f.set("metadata[minutes]", String(mins));
    const sr = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: f.toString(),
    });
    const s = await sr.json().catch(() => ({}));
    if (!sr.ok || !s.url) {
      console.log("Checkout not created. Stripe status:", sr.status, s && s.error && s.error.message);
      return json(502, { error: "Stripe didn't open the checkout." });
    }
    return json(200, { url: s.url });
  } catch (err) {
    console.log("Checkout error:", err && err.message);
    return json(500, { error: "Something went wrong." });
  }
};
