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

function buildText(first, link, email, expires) {
  return [
    first ? `Hi ${first},` : "Hi,",
    "",
    "Welcome to the Thinkr ambassador team. Your ambassador portal is ready.",
    "",
    "Open this link to pick your password:",
    link,
    "",
    `This link expires at ${expires}, one hour after this email was sent. Please open it and set your password before then.`,
    "",
    `If it has expired, no problem: go to ${PORTAL}, choose "Email me the link" and enter ${email} to get a new one.`,
    "",
    "In the portal you can see who has named you, how close you are to this month's goal and what you have earned. Our founder will also add you to the ambassador group chat.",
    "",
    "If you have a question, just reply to this email or write to jointhinkr@gmail.com.",
    "",
    "Thank you,",
    "The Thinkr team",
    "https://thinkr.social",
  ].join("\n");
}

function buildHtml(first, link, email, expires) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<p>${first ? `Hi ${esc(first)},` : "Hi,"}</p>
<p>Welcome to the Thinkr ambassador team. Your ambassador portal is ready.</p>
<p><a href="${esc(link)}" style="display:inline-block;background:#2B3FD6;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Set your password</a></p>
<p><strong>This link expires at ${esc(expires)}</strong>, one hour after this email was sent. Please open it and set your password before then.</p>
<p>If it has expired, no problem: go to the <a href="${PORTAL}">ambassador login</a>, choose "Email me the link" and enter ${esc(email)} to get a new one.</p>
<p>In the portal you can see who has named you, how close you are to this month's goal and what you have earned. Our founder will also add you to the ambassador group chat.</p>
<p>If you have a question, just reply to this email or write to <a href="mailto:jointhinkr@gmail.com">jointhinkr@gmail.com</a>.</p>
<p>Thank you,<br>The Thinkr team<br><a href="https://thinkr.social">thinkr.social</a></p>
</div>`;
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
  const expires = expiryText(started + LINK_MINUTES * 60000);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [out.email], reply_to: REPLY_TO, subject: "Your Thinkr ambassador login",
        text: buildText(first, out.link, out.email, expires), html: buildHtml(first, out.link, out.email, expires) }),
    });
    if (!res.ok) return json(502, { error: "The email didn't send. Resend status " + res.status + "." });
  } catch (err) {
    return json(502, { error: "The email didn't send." });
  }
  return json(200, { ok: true, to: out.email });
};
