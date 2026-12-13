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
const P = require("../../tutoring-site/pricing");
const { quoteFor } = require("./pay-link");

const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const esc = (v) => String(v || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const firstName = (n) => String(n || "").trim().split(/\s+/)[0].replace(/[<>&"]/g, "").slice(0, 40);
const money = (c) => "$" + (c / 100).toFixed(c % 100 ? 2 : 0);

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

function whenText(iso) {
  const d = new Date(iso), tz = { timeZone: "America/New_York" };
  return d.toLocaleDateString("en-US", { ...tz, weekday: "long", month: "long", day: "numeric" }) + " at " +
    d.toLocaleTimeString("en-US", { ...tz, hour: "numeric", minute: "2-digit" }) + " Eastern time";
}

function buildText(v) {
  const who = v.tutor ? `${v.tutor}, a ${v.level ? v.level.toLowerCase() + " " : ""}tutor,` : "a tutor";
  return [
    v.parent ? `Hi ${v.parent},` : "Hi,",
    "",
    `${v.student ? v.student + "'s" : "Your student's"} ${v.course} session is set with ${who}.`,
    "",
    `When: ${v.when}, ${v.length}${v.weekly ? ", then every week at the same time" : ""}`,
    ...(v.level ? [`Tutor level: ${v.level}`] : []),
    ...(v.total ? [`Price: ${v.total}`] : []),
    "",
    ...(v.prepaid
      ? ["This session is already covered. The Google Meet link is on your family page:", v.link]
      : [
          "Nothing was charged when you booked. Please pay with the link below before the session. The price is this tutor's rate.",
          v.pay || v.link,
          "",
          "After you pay, the Google Meet link shows on your family page:",
          v.link,
          "",
          "If it is still unpaid 12 hours before the session, we free that time. Cancel at least 24 hours ahead for a full refund.",
        ]),
    "",
    "If you have a question, just reply to this email or write to jointhinkr@gmail.com.",
    "",
    "Thank you,",
    "The Thinkr team",
    "https://thinkr.social",
  ].join("\n");
}

function buildHtml(v) {
  const e = { ...v, parent: esc(v.parent), student: esc(v.student), course: esc(v.course), tutor: esc(v.tutor), level: esc(v.level) };
  const who = e.tutor ? `${e.tutor}${e.level ? `, a ${e.level.toLowerCase()} tutor` : ""}` : "a tutor";
  const payBtn = v.pay ? `<p><a href="${v.pay}" style="display:inline-block;background:#2B3FD6;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Pay ${esc(v.total || "")}</a></p>` : "";
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<p>${e.parent ? `Hi ${e.parent},` : "Hi,"}</p>
<p>${e.student ? e.student + "'s" : "Your student's"} ${e.course} session is set with ${who}.</p>
<p><strong>When:</strong> ${esc(v.when)}, ${esc(v.length)}${v.weekly ? ", then every week at the same time" : ""}${e.level ? `<br><strong>Tutor level:</strong> ${e.level}` : ""}${v.total ? `<br><strong>Price:</strong> ${esc(v.total)}` : ""}</p>
<p>${v.prepaid ? "This session is already covered. The Google Meet link is on your family page." : "Nothing was charged when you booked. Please pay with the button below before the session. The price is this tutor's rate."}</p>
${payBtn}
<p><a href="${v.link}">Open your family page</a></p>
${v.prepaid ? "" : "<p>After you pay, the Google Meet link shows on your family page. If it is still unpaid 12 hours before the session, we free that time. Cancel at least 24 hours ahead for a full refund.</p>"}
<p>If you have a question, just reply to this email or write to <a href="mailto:jointhinkr@gmail.com">jointhinkr@gmail.com</a>.</p>
<p>Thank you,<br>The Thinkr team<br><a href="https://thinkr.social">thinkr.social</a></p>
</div>`;
}

// The "session is set" email with the family page link (pay, then Meet link). reader: an admin's
// session or the service role key. Also used by suggestion-answer.js when a family approves a tutor.
async function sendMatchEmail(id, reader, key) {
  const [r] = await sbGet(`session_requests?id=eq.${id}&select=*`, reader);
  if (!r) return { status: 404, error: "That request wasn't found." };
  if (r.status !== "matched" || !r.session_start) return { status: 400, error: "Confirm the match with a time first." };
  const [c] = await sbGet(`session_request_contacts?request_id=eq.${id}&select=*`, reader);
  const to = String((c && c.email) || "").trim();
  if (!EMAIL_RE.test(to)) return { status: 400, error: "This family has no valid email address." };
  const [t] = r.claimed_by ? await sbGet(`portal_tutors?user_id=eq.${r.claimed_by}&select=first_name,level`, reader) : [];

  const minutes = r.session_minutes || 60;
  let fv = {};
  try { const f = await rpc("portal_family_view", { p_token: r.family_token }, SUPABASE_ANON_KEY); if (f.ok) fv = (await f.json()) || {}; } catch (_) {}
  const prepaid = (fv.sessions_paid || 0) > 0;
  const q = quoteFor({
    price_key: r.price_key, session_minutes: minutes, hours_requested: r.hours_requested,
    tutor_type: r.tutor_type, tutor_level: t && t.level, family_hours: fv.family_hours || 0,
  }, prepaid ? 999999 : 0, process.env);
  const v = {
    parent: firstName(c.parent_name), student: firstName(c.student_first_name), course: [r.course, r.second_course].filter(Boolean).join(" and ").slice(0, 250),
    tutor: t ? firstName(t.first_name) : "", level: q.level || (t && t.level) || "", when: whenText(r.session_start), minutes,
    length: minutes % 60 ? minutes + " minutes" : minutes === 60 ? "1 hour" : minutes / 60 + " hours", weekly: !!r.weekly,
    total: prepaid ? "" : (q.price_text || (q.owed_cents ? money(q.owed_cents) : "")),
    prepaid,
    pay: prepaid ? "" : (q.url ? P.withRef(q.url, r.family_token) : ""),
    link: "https://thinkr.social/family/#" + r.family_token,
  };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject: v.student ? `${v.student}'s tutoring session is set` : "Your tutoring session is set", text: buildText(v), html: buildHtml(v) }),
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
exports.buildHtml = buildHtml;
exports.buildText = buildText;
