// Delete my account (Dec 15, 2026, Cami: "do both"). POST with the person's own sign-in (Authorization: Bearer).
// 1. Checks the sign-in with Supabase. 2. account_erase erases the name, email, phone, birthday and city and keeps
// bookings, payments, tutor pay, chats and agreements as records; it refuses while an upcoming paid session or
// unpaid tutor pay exists, and for admins. 3. Closes the login: the sign-in email is replaced and the login is
// blocked, so nobody can sign in with it again. 4. Emails the Thinkr team that an account was deleted.
// Needs SUPABASE_SERVICE_ROLE_KEY and RESEND_API_KEY.
const crypto = require("crypto");

const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFubmpqdnh4cGZreHF6em53bGN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEwNDU1NzMsImV4cCI6MjA5NjYyMTU3M30.UZ_K_WFRf5ceplC1k6CqDJiY2zFpxVwKMbi9G2cTDAM";
const TEAM = "jointhinkr@gmail.com";
const FROM = "Thinkr <hello@thinkr.social>";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const WHY = {
  admin: "Admin accounts can't be deleted here.",
  upcoming: "You have an upcoming paid session. You can delete your account once it's over, or message the Thinkr team to cancel it.",
  plus: "You have a Thinkr+ membership that renews. Cancel it on the Thinkr+ page first, then you can delete your account.",
  pay: "Thinkr still owes you tutor pay. You can delete your account once it's paid out.",
};
const ROLE = { tutor: "Tutor", ambassador: "Ambassador", family: "Student or family" };

const reply = (code, obj) => ({ statusCode: code, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(obj) });
const svc = (key) => ({ apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function handler(event, { env = process.env, fetchFn = fetch } = {}) {
  if (event.httpMethod !== "POST") return reply(405, { ok: false });
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return reply(500, { ok: false, error: "This isn't set up yet. Message the Thinkr team at jointhinkr@gmail.com." });
  const h = event.headers || {};
  const auth = String(h.authorization || h.Authorization || "");
  if (!/^Bearer [A-Za-z0-9._-]{20,}$/.test(auth)) return reply(401, { ok: false, error: "Please log in again." });

  const who = await fetchFn(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: auth } });
  if (!who.ok) return reply(401, { ok: false, error: "Please log in again." });
  const user = await who.json();
  if (!user || !UUID_RE.test(String(user.id || ""))) return reply(401, { ok: false, error: "Please log in again." });

  const er = await fetchFn(`${SUPABASE_URL}/rest/v1/rpc/account_erase`, {
    method: "POST", headers: svc(key), body: JSON.stringify({ p_uid: user.id, p_email: user.email || "" }) });
  if (!er.ok) return reply(500, { ok: false, error: "That didn't go through. Try again, or message the Thinkr team." });
  const res = await er.json();
  if (!res || !res.ok) return reply(409, { ok: false, error: WHY[res && res.reason] || "That didn't go through. Try again, or message the Thinkr team." });

  const close = await fetchFn(`${SUPABASE_URL}/auth/v1/admin/users/${user.id}`, {
    method: "PUT", headers: svc(key),
    body: JSON.stringify({ email: `deleted-${user.id}@deleted.invalid`, email_confirm: true, password: crypto.randomBytes(32).toString("hex"),
      ban_duration: "876000h", user_metadata: {} }) });
  if (!close.ok) console.log("Login not closed. Status:", close.status);

  if (env.RESEND_API_KEY) {
    const roles = (res.roles || []).map((r) => ROLE[r] || r).join(", ") || "Login only";
    const when = new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
    const lines = [`An account was deleted on thinkr.social on ${when} ET.`, `Name: ${res.name || "Not on file"}`, `Email: ${user.email || "Not on file"}`, `Account type: ${roles}`,
      "Their name, email, phone, birthday and city were erased and their login no longer works. Their bookings, payments, tutor pay, chats and signed agreements stay in Admin under Deleted account.",
      close.ok ? "" : "The login could not be closed automatically. Block it in Supabase under Authentication."].filter(Boolean);
    const m = await fetchFn("https://api.resend.com/emails", {
      method: "POST", headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [TEAM], subject: "An account was deleted on Thinkr", text: lines.join("\n\n"),
        html: `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">${lines.map((l) => `<p>${esc(l)}</p>`).join("")}</div>` }) });
    if (!m.ok) console.log("Delete notice not sent. Resend status:", m.status);
  }
  return reply(200, { ok: true });
}

exports.handler = (event) => handler(event);
exports._handler = handler;
