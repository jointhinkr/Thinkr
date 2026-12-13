// Sends a family their "your session is set" email with a link to their family page,
// where they pay and then see the Google Meet link and their tutor's card.
// Called two ways:
//  - from Admin, when Cami confirms a match or presses Email family (reads with her own admin session),
//  - from the session board, right after a tutor claims a booking (Dec 4, 2026, automatic matching).
//    The tutor can't read family details, so the function checks portal_needs_family_email with the
//    tutor's session (only the tutor who claimed it, once) and then reads with SUPABASE_SERVICE_ROLE_KEY.
//    The tutor never gets the family's email back.
// Needs RESEND_API_KEY (and SUPABASE_SERVICE_ROLE_KEY for the tutor path) in Netlify's environment variables.

const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFubmpqdnh4cGZreHF6em53bGN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEwNDU1NzMsImV4cCI6MjA5NjYyMTU3M30.UZ_K_WFRf5ceplC1k6CqDJiY2zFpxVwKMbi9G2cTDAM";
const FROM = "Thinkr <hello@thinkr.social>";
const REPLY_TO = "jointhinkr@gmail.com";
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const { quoteById } = require("../lib/booking-quote");
const { paymentUrl } = require("../lib/checkout");
const { claimEmail } = require("../lib/pricing");

const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const firstName = (n) => String(n || "").trim().split(/\s+/)[0].replace(/[<>&"]/g, "").slice(0, 40);

async function sbGet(path, jwt) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}` } });
  if (!res.ok) throw new Error("Supabase " + res.status);
  return res.json();
}
async function rpc(name, body, jwt) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST", headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" }, body: JSON.stringify(body || {}),
  });
  return res;
}

// The "session is set" email. reader: an admin's
// session or the service role key. Also used by suggestion-answer.js when a family approves a tutor.
async function sendMatchEmail(id, reader, key) {
  const [r] = await sbGet(`session_requests?id=eq.${id}&select=*`, reader);
  if (!r) return { status: 404, error: "That request wasn't found." };
  if (r.status !== "matched" || !r.session_start) return { status: 400, error: "Confirm the match with a time first." };
  const [c] = await sbGet(`session_request_contacts?request_id=eq.${id}&select=*`, reader);
  const to = String((c && c.email) || "").trim();
  if (!EMAIL_RE.test(to)) return { status: 400, error: "This family has no valid email address." };

  const loaded = await quoteById(id, reader);
  const q = loaded && loaded.quote;
  const isClass = r.price_key === "group" || r.price_key === "class";
  if (!q && !isClass) return { status: 400, error: "We couldn't price this session. Check the tutor's level, then try again." };
  if (!q && isClass) {
    const familyUrl = "https://thinkr.social/family/#" + r.family_token;
    const parent = firstName(c.parent_name);
    const student = firstName(c.student_first_name);
    const course = [r.course, r.second_course].filter(Boolean).join(" and ").slice(0, 250);
    const text = [
      parent ? `Hi ${parent},` : "Hi,",
      "",
      `${student ? student + "'s" : "Your"} ${course} class is set.`,
      "A class is $30 per student per hour. Nothing was charged when you booked.",
      "",
      familyUrl,
      "",
      "Thank you,",
      "The Thinkr team",
    ].join("\n");
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject: "Your Thinkr class is set", text }),
    });
    if (!res.ok) return { status: 502, error: "The email didn't send. Resend status " + res.status + "." };
    await fetch(`${SUPABASE_URL}/rest/v1/session_requests?id=eq.${id}`, {
      method: "PATCH",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${reader}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ family_emailed_at: new Date().toISOString() }),
    });
    return { to };
  }
  let payUrl = "";
  try {
    const pay = await paymentUrl(process.env, q, r.family_token);
    payUrl = pay.url || "";
  } catch (err) {
    console.log("Payment link not built:", err && err.message);
  }
  const familyUrl = "https://thinkr.social/family/#" + r.family_token;
  const mail = claimEmail(q, {
    parent: firstName(c.parent_name),
    student: firstName(c.student_first_name),
    course: [r.course, r.second_course].filter(Boolean).join(" and ").slice(0, 250),
    payUrl,
    familyUrl,
  });
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject: mail.subject, text: mail.text, html: mail.html }),
  });
  if (!res.ok) return { status: 502, error: "The email didn't send. Resend status " + res.status + "." };
  await fetch(`${SUPABASE_URL}/rest/v1/session_requests?id=eq.${id}`, {
    method: "PATCH",
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${reader}`, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ family_emailed_at: new Date().toISOString() }),
  });
  return { to };
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Use POST." });
  const jwt = String(event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
  let id;
  try { id = JSON.parse(event.body || "{}").id; } catch (_) {}
  if (!jwt || !/^[0-9a-f-]{36}$/.test(String(id || ""))) return json(400, { error: "Missing request or sign-in." });
  const key = process.env.RESEND_API_KEY;
  if (!key) return json(500, { error: "Email isn't set up on the site yet (RESEND_API_KEY is missing)." });
  try {
    const admin = await rpc("is_portal_admin", {}, jwt);
    const isAdmin = admin.ok && (await admin.json()) === true;
    let reader = jwt;
    if (!isAdmin) {
      // A tutor who just claimed this booking: allowed once, and only while the family hasn't been emailed.
      const ok = await rpc("portal_needs_family_email", { p_id: id }, jwt);
      if (!ok.ok || (await ok.json()) !== true) return json(403, { error: "Only the Thinkr team or the tutor who claimed this booking can send this." });
      reader = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!reader) return json(500, { error: "The family email isn't set up for tutor claims yet." });
    }

    const out = await sendMatchEmail(id, reader, key);
    if (out.error) return json(out.status || 500, { error: out.error });
    const to = out.to;
    return json(200, isAdmin ? { ok: true, to } : { ok: true });
  } catch (err) {
    console.log("Match email not sent:", err && err.message);
    return json(500, { error: "Something went wrong sending the email. Try again in a minute." });
  }
};

exports.sendMatchEmail = sendMatchEmail;
