// Returns the Stripe payment link for one booking, priced at the claiming tutor's level.
// The family page and the claim email both use this. It never creates or changes anything
// in Stripe. Links we already have are used when the amount matches. New amounts are read
// from environment variables the owner sets after creating the payment links.
//
//   STRIPE_HOUR_HS_URL, STRIPE_HOUR_COLLEGE_URL, STRIPE_HOUR_GRAD_URL
//     Payment links at $55, $70 and $80 an hour. Quantity is the number of hours.
//   STRIPE_HW30_HS_URL, STRIPE_HW30_COLLEGE_URL, STRIPE_HW30_GRAD_URL
//     One-time links for 30-minute homework help: $27.50, $35.00 and $40.00.
//   STRIPE_DIFF_1500_URL, STRIPE_DIFF_1000_URL, STRIPE_DIFF_2500_URL
//     Optional links for a remaining balance of $15, $10 or $25, when a family
//     already paid less than the claiming tutor's rate.
//
// Needs SUPABASE_SERVICE_ROLE_KEY so it can read the booking without showing the
// family's email to anyone else. The 48-character family token is the only key.

const { SUPABASE_URL, SUPABASE_ANON_KEY } = require("../lib/tutor-alert");
const P = require("../../tutoring-site/pricing");

const TOKEN_RE = /^[0-9a-f]{48}$/;

function envLink(env, name) {
  const v = String((env && env[name]) || "").trim();
  return /^https:\/\/buy\.stripe\.com\/[A-Za-z0-9]+$/.test(v) ? v : "";
}

function quoteFor(row, paidCents, env) {
  const key = P.levelKey(row.price_key) || P.levelKey(row.tutor_level) || P.levelKey(row.tutor_type);
  const minutes = row.session_minutes || (String(row.hours) === "0.5" ? 30 : (Number(row.hours_requested) || 1) * 60);
  const feeWaived = Number(row.family_hours) >= 10 && minutes > 30;
  const pkg = /package of (5|10|20) sessions/i.exec(row.tutor_type || "");
  const packageSize = pkg ? Number(pkg[1]) : 0;
  const amount = P.owed({ key, minutes, feeWaived, packageSize });
  const lines = amount == null ? { total: null, text: "" } : P.priceLines({ key, minutes, feeWaived, packageSize });
  const due = amount == null ? null : Math.max(0, amount - (paidCents || 0));
  let url = "";
  if (due === 0) url = "";
  else if (paidCents > 0 && due > 0) {
    url = envLink(env, "STRIPE_DIFF_" + due + "_URL");
  } else if (minutes === 30 && !packageSize) {
    url = envLink(env, "STRIPE_HW30_" + String(key || "").toUpperCase() + "_URL");
  } else if (!packageSize && minutes % 60 === 0 && minutes > 60 && !feeWaived) {
    url = envLink(env, "STRIPE_HOUR_" + String(key || "").toUpperCase() + "_URL") || P.knownLink({ key, minutes, feeWaived, packageSize });
  } else {
    url = envLink(env, "STRIPE_HOUR_" + String(key || "").toUpperCase() + "_URL");
    if (minutes !== 60 || feeWaived || packageSize) url = P.knownLink({ key, minutes, feeWaived, packageSize }) || url;
    if (minutes === 60 && !feeWaived && !packageSize) url = P.knownLink({ key, minutes, feeWaived, packageSize }) || url;
  }
  return {
    key, minutes, feeWaived, packageSize, owed_cents: amount, paid_cents: paidCents || 0,
    due_cents: due, level: P.LEVEL_NAME[key] || "", price_text: lines.text, url,
  };
}

async function sb(path, key, method, body) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: method || "GET",
    headers: {
      apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${key}`,
      "Content-Type": "application/json", Prefer: "return=representation",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error("Supabase " + res.status);
  return res.json();
}

async function lookup(token, env) {
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service) return { error: "The payment link isn't set up yet.", status: 500 };
  const [r] = await sb(`session_requests?family_token=eq.${token}&select=id,status,course,tutor_type,price_key,session_minutes,hours_requested,session_start,claimed_by,family_token`, service);
  if (!r) return { error: "We couldn't find that booking.", status: 404 };
  let tutorLevel = "";
  if (r.claimed_by) {
    const [t] = await sb(`portal_tutors?user_id=eq.${r.claimed_by}&select=level,first_name`, service);
    if (t) { tutorLevel = t.level || ""; r.tutor_first = t.first_name || ""; }
  }
  r.tutor_level = tutorLevel;
  const [c] = await sb(`session_request_contacts?request_id=eq.${r.id}&select=email`, service);
  let familyHours = 0;
  if (c && c.email) {
    const hours = await fetch(`${SUPABASE_URL}/rest/v1/rpc/portal_family_paid_hours`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${service}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_email: c.email }),
    });
    if (hours.ok) familyHours = Number(await hours.json()) || 0;
  }
  r.family_hours = familyHours;
  const pays = await sb(`session_payments?request_id=eq.${r.id}&select=amount_cents,discount_cents`, service);
  const paid = (pays || []).reduce((s, p) => s + (Number(p.amount_cents) || 0) - (Number(p.discount_cents) || 0), 0);
  const q = quoteFor(r, paid, env);
  return {
    status: 200,
    body: {
      ok: true,
      owed_cents: q.owed_cents,
      paid_cents: q.paid_cents,
      due_cents: q.due_cents,
      level: q.level,
      minutes: q.minutes,
      price_text: q.price_text,
      url: q.url ? P.withRef(q.url, token) : "",
      when: r.session_start ? P.formatEtLong(r.session_start) : "",
      tutor: r.tutor_first || "",
    },
  };
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "Use POST." };
  let token = "";
  try { token = String(JSON.parse(event.body || "{}").token || ""); } catch (_) {}
  if (!TOKEN_RE.test(token)) return { statusCode: 400, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: "Bad link." }) };
  try {
    const out = await lookup(token, process.env);
    return { statusCode: out.status || 200, headers: { "Content-Type": "application/json" }, body: JSON.stringify(out.body || { error: out.error }) };
  } catch (err) {
    console.log("pay-link failed:", err && err.message);
    return { statusCode: 500, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ error: "The payment link didn't load. Reload the page in a minute." }) };
  }
};

exports.quoteFor = quoteFor;
exports.envLink = envLink;
