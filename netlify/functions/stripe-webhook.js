// Stripe tells the site when a family pays. The family page's pay buttons carry the
// request's private token as Stripe's client_reference_id, so the payment lands on the
// right session and the family's Google Meet link appears on their page.
// Tips from the "Tip your tutor" link are recorded separately, under the right tutor.
//
// Setup (once): in Stripe, add a webhook endpoint for
//   https://thinkr.social/.netlify/functions/stripe-webhook
// with the event checkout.session.completed, then in Netlify add two environment variables:
//   STRIPE_WEBHOOK_SECRET      (the endpoint's signing secret from Stripe, starts with whsec_)
//   SUPABASE_SERVICE_ROLE_KEY  (from Supabase, Project Settings, API)
// Until both are set, this does nothing and payments can be marked by hand in Admin.

const crypto = require("crypto");
const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const TOLERANCE_SECONDS = 600;

function verify(raw, header, secret) {
  const parts = String(header || "").split(",").map((p) => p.trim().split("="));
  const t = (parts.find((p) => p[0] === "t") || [])[1];
  const sigs = parts.filter((p) => p[0] === "v1").map((p) => p[1]);
  if (!t || !sigs.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > TOLERANCE_SECONDS) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${raw}`, "utf8").digest("hex");
  return sigs.some((s) => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "" };
  const secret = process.env.STRIPE_WEBHOOK_SECRET, service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret || !service) {
    console.log("Stripe webhook skipped: STRIPE_WEBHOOK_SECRET or SUPABASE_SERVICE_ROLE_KEY is not set.");
    return { statusCode: 503, body: "Not set up" };
  }
  const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "";
  const sig = event.headers["stripe-signature"] || event.headers["Stripe-Signature"];
  if (!verify(raw, sig, secret)) return { statusCode: 400, body: "Bad signature" };

  let evt;
  try { evt = JSON.parse(raw); } catch (_) { return { statusCode: 400, body: "Bad JSON" }; }
  const types = ["checkout.session.completed", "checkout.session.async_payment_succeeded"];
  if (!types.includes(evt.type)) return { statusCode: 200, body: "Ignored" };
  const s = (evt.data && evt.data.object) || {};
  const ref = String(s.client_reference_id || "");
  if (s.payment_status !== "paid") return { statusCode: 200, body: "Not paid" };

  // Tips come from the "Tip your tutor" payment link. The family page adds tip_<token>,
  // and every tip asks for the tutor's name in a custom field.
  const nameField = (s.custom_fields || []).find((f) => /tutor/i.test(`${f.key || ""} ${(f.label && f.label.custom) || ""}`));
  const isTip = ref.startsWith("tip_") || !!nameField;
  const token = isTip ? ref.replace(/^tip_/, "") : ref;
  // A session or package bought from a public link has no family token. Match it by the buyer's email instead;
  // if that finds no single family, it waits in Admin under "Payments to match".
  const byEmail = !isTip && !/^[0-9a-f]{48}$/.test(token);
  const email = String((s.customer_details && s.customer_details.email) || s.customer_email || "").slice(0, 200);

  const rpc = isTip ? "portal_record_stripe_tip" : byEmail ? "portal_record_stripe_payment_email" : "portal_record_stripe_payment";
  const args = byEmail ? { p_email: email, p_ref: String(s.id || evt.id), p_amount: Number(s.amount_total) || 0 }
    : { p_token: /^[0-9a-f]{48}$/.test(token) ? token : null, p_ref: String(s.id || evt.id), p_amount: Number(s.amount_total) || 0 };
  if (isTip) args.p_name = nameField && nameField.text ? String(nameField.text.value || "").slice(0, 120) : null;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${rpc}`, {
    method: "POST",
    headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (!res.ok) {
    console.log("Stripe webhook: payment not recorded. Status:", res.status);
    return { statusCode: 500, body: "Not recorded" };
  }
  return { statusCode: 200, body: "Recorded" };
};
