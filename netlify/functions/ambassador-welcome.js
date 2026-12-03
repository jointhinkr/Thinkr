// Emails an approved ambassador their login: a "set your password" button for the ambassador
// portal. Called from the portal's Admin page when an ambassador is approved, added, or when
// "Send login email" is pressed. Only works for a signed-in portal admin: it passes the admin's
// own session to the portal-admin function, which checks it and makes the one-time link.
// The link goes straight into the email and is never shown on the page.
// Needs RESEND_API_KEY in Netlify's environment variables.

const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFubmpqdnh4cGZreHF6em53bGN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEwNDU1NzMsImV4cCI6MjA5NjYyMTU3M30.UZ_K_WFRf5ceplC1k6CqDJiY2zFpxVwKMbi9G2cTDAM";
const FROM = "Thinkr <hello@thinkr.social>";
const REPLY_TO = "jointhinkr@gmail.com";
const PORTAL = "https://thinkr.social/portal/?for=ambassador";

const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const esc = (v) => String(v || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// The link lasts one hour (Supabase: Sign In / Providers, Email OTP expiration, 3600 seconds).
const LINK_MINUTES = 60;
// "10:43 PM ET on Wednesday, Dec 2". Rounded down to the minute so it's never later than the real expiry.
function expiryText(ms) {
  const d = new Date(Math.floor(ms / 60000) * 60000), tz = { timeZone: "America/New_York" };
  const time = d.toLocaleTimeString("en-US", { ...tz, hour: "numeric", minute: "2-digit" });
  const day = d.toLocaleDateString("en-US", { ...tz, weekday: "long", month: "short", day: "numeric" });
  return `${time} ET on ${day}`;
}
const clean = (n) => String(n || "").replace(/[<>&"]/g, "").slice(0, 40);

const BANNER = "https://thinkr.social/email/thinkr-banner.png";
const hl = (v) => `<span style="background-color:#fbe46a">${esc(v)}</span>`;

function buildText(first, link, email, expires, school) {
  return [
    "Congratulations!",
    school ? `You're officially a Thinkr ambassador for ${school}.` : "You're officially a Thinkr ambassador.",
    "",
    first ? `Hi ${first},` : "Hi,",
    "",
    school
      ? `We're so excited to have you representing Thinkr at ${school}! Your ambassador portal is set up and ready for you.`
      : "We're so excited to have you representing Thinkr! Your ambassador portal is set up and ready for you.",
    "",
    "YOUR LOGIN",
    `Email: ${email}`,
    "Set your password here:",
    link,
    "",
    `Heads up: please set your password within an hour (by ${expires}), or this link will expire. If that happens, no worries! Just email us at jointhinkr@gmail.com and we'll send you a new one ASAP.`,
    "",
    "WHAT'S NEXT",
    "1. Set your password within the hour.",
    "2. Check your ambassador page for your monthly goal and progress.",
    "3. Start spreading the word! You earn bonuses for the tutors and families you bring to Thinkr.",
    "",
    "So glad you're here!",
    "Cami",
    "Founder, Thinkr",
    "https://thinkr.social",
  ].join("\n");
}

function buildHtml(first, link, email, expires, school) {
  const P = 'style="margin:0 0 6px 0"';
  return `<table width="100%" cellpadding="0" cellspacing="0" bgcolor="#f2f4fd" style="background-color:#f2f4fd"><tr><td style="padding:24px 12px;font-family:Helvetica,Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:600px;margin:0 auto;background-color:#ffffff;border-radius:16px">
<tr><td style="padding:36px 32px 8px 32px;text-align:center">
<p style="margin:0;font-size:30px;color:#f5c518">&#10022;</p>
<h1 style="margin:6px 0 8px 0;font-size:34px;line-height:1.2;color:#2b3fd6;font-weight:800">Congratulations!</h1>
<p style="margin:0;font-size:19px;line-height:1.4;color:#1c1f3a;font-weight:600">You&#39;re officially a Thinkr ambassador${school ? ` for ${esc(school)}` : ""}.</p>
</td></tr>
<tr><td style="padding:24px 32px 0 32px;font-size:16px;line-height:1.6;color:#1c1f3a">
<p style="margin:0 0 14px 0">${first ? `Hi ${esc(first)},` : "Hi,"}</p>
<p style="margin:0 0 20px 0">We&#39;re so excited to have you representing Thinkr${school ? ` at ${esc(school)}` : ""}! Your ambassador portal is set up and ready for you.</p>
</td></tr>
<tr><td style="padding:0 32px">
<table width="100%" cellpadding="0" cellspacing="0" bgcolor="#eef0fc" style="background-color:#eef0fc;border-radius:12px">
<tr><td style="padding:20px 22px;font-size:16px;line-height:1.7;color:#1c1f3a">
<p style="margin:0 0 6px 0;font-size:13px;letter-spacing:1px;text-transform:uppercase;color:#2b3fd6;font-weight:700">Your login</p>
<p style="margin:0 0 14px 0"><b>Email:</b> ${esc(email)}</p>
<table cellpadding="0" cellspacing="0"><tr><td bgcolor="#2b3fd6" style="background-color:#2b3fd6;border-radius:999px"><a href="${esc(link)}" style="display:inline-block;padding:12px 24px;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px">Set your password</a></td></tr></table>
<p style="margin:14px 0 0 0;font-size:14px;line-height:1.5;color:#4a4f6e"><b style="color:#2b3fd6">Heads up:</b> please set your password within an hour (by ${hl(expires)}), or this link will expire. If that happens, no worries! Just email us at <a href="mailto:jointhinkr@gmail.com">jointhinkr@gmail.com</a> and we&#39;ll send you a new one ASAP.</p>
</td></tr></table>
</td></tr>
<tr><td style="padding:24px 32px 0 32px;font-size:16px;line-height:1.6;color:#1c1f3a">
<p style="margin:0 0 8px 0;font-size:13px;letter-spacing:1px;text-transform:uppercase;color:#2b3fd6;font-weight:700">What&#39;s next</p>
<p ${P}>1. Set your password within the hour.</p>
<p ${P}>2. Check your ambassador page for your monthly goal and progress.</p>
<p style="margin:0 0 20px 0">3. Start spreading the word! You earn bonuses for the tutors and families you bring to Thinkr.</p>
<p style="margin:0 0 4px 0">So glad you&#39;re here!</p>
<p style="margin:0;font-weight:700">Cami</p>
<p style="margin:0 0 28px 0;font-size:14px;color:#4a4f6e">Founder, Thinkr</p>
</td></tr>
<tr><td style="padding:0"><img src="${BANNER}" alt="thinkr" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:0 0 16px 16px"></td></tr>
</table>
<p style="text-align:center;margin:14px 0 0 0;font-size:12px;color:#8a8fae"><a href="https://thinkr.social" style="color:#8a8fae">thinkr.social</a></p>
</td></tr></table>`;
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Use POST." });
  const jwt = String(event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch (_) {}
  const id = String(body.ambassador_id || "");
  const email = String(body.email || "").trim();
  if (!jwt || (!/^[0-9a-f-]{36}$/.test(id) && !email)) return json(400, { error: "Missing ambassador or sign-in." });
  const key = process.env.RESEND_API_KEY;
  if (!key) return json(500, { error: "Email isn't set up on the site yet (RESEND_API_KEY is missing)." });

  let out;
  const started = Date.now(); // the link is made after this, so this time plus an hour is never late
  try {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/portal-admin`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" },
      body: JSON.stringify({ action: "ambassador_login_link", ...(id ? { ambassador_id: id } : {}), ...(email ? { email } : {}) }),
    });
    out = await res.json().catch(() => ({}));
    if (!res.ok) return json(res.status, { error: out.error || "Couldn't make the login (" + res.status + ")." });
  } catch (err) {
    return json(502, { error: "Couldn't reach the portal." });
  }
  if (out.tutor) return json(200, { ok: true, tutor: true, to: out.email });
  if (!out.link || !/^https:\/\/annjjvxxpfkxqzznwlcv\.supabase\.co\//.test(out.link)) return json(502, { error: "Couldn't make the login link." });

  const first = clean(out.first_name);
  const school = String(out.school || "").replace(/[<>&"]/g, "").slice(0, 80);
  const expires = expiryText(started + LINK_MINUTES * 60000);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [out.email], reply_to: REPLY_TO, subject: "Congratulations! You're officially a Thinkr ambassador \u2726",
        text: buildText(first, out.link, out.email, expires, school), html: buildHtml(first, out.link, out.email, expires, school) }),
    });
    if (!res.ok) return json(502, { error: "The email didn't send. Resend status " + res.status + "." });
  } catch (err) {
    return json(502, { error: "The email didn't send." });
  }
  return json(200, { ok: true, to: out.email });
};
