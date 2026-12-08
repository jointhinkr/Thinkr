// Session recordings (Dec 6, 2026). Tutors add the Google Meet recording or transcript after each paid
// session, and only then is the session complete and counted in their pay.
// POST JSON with the tutor's or admin's sign-in:
//   { action: "sign", payment_id, name } checks the caller may add the file for that session and returns a
//     one-time upload link into the private session-records bucket (files up to 50 MB go straight to storage).
//   { action: "open", payment_id } returns a link to the file that works for 5 minutes, for the tutor on that
//     session or an admin.
//   { action: "family_open", token, payment_id } (no sign-in) does the same for the family of that booking,
//     using their family page link code.
// After uploading, the page calls portal_complete_session, which checks the file is there.
// Needs SUPABASE_SERVICE_ROLE_KEY.
const crypto = require("crypto");
const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFubmpqdnh4cGZreHF6em53bGN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEwNDU1NzMsImV4cCI6MjA5NjYyMTU3M30.UZ_K_WFRf5ceplC1k6CqDJiY2zFpxVwKMbi9G2cTDAM";
const TYPES = {
  pdf: "application/pdf", txt: "text/plain", vtt: "text/vtt",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4a: "audio/mp4", mp3: "audio/mpeg",
};
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const reply = (code, obj) => ({ statusCode: code, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(obj) });
const userHeaders = (jwt) => ({ apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" });
const svcHeaders = (key, extra) => ({ apikey: key, Authorization: `Bearer ${key}`, ...(extra || {}) });
const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");

async function rpc(name, body, jwt, fetchFn) {
  const res = await fetchFn(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: userHeaders(jwt), body: JSON.stringify(body) });
  if (!res.ok) return null;
  return res.json();
}

// A link to one stored file that works for 5 minutes.
async function signed(path, key, fetchFn) {
  if (typeof path !== "string" || !path) return reply(404, { ok: false, error: "That file isn't available." });
  const res = await fetchFn(`${SUPABASE_URL}/storage/v1/object/sign/session-records/${encPath(path)}`, {
    method: "POST", headers: svcHeaders(key, { "Content-Type": "application/json" }), body: JSON.stringify({ expiresIn: 300 }) });
  const j = res.ok ? await res.json() : null;
  const u = j && (j.signedURL || j.signedUrl);
  if (!u) return reply(502, { ok: false, error: "That file didn't open. Try again." });
  return reply(200, { ok: true, url: `${SUPABASE_URL}/storage/v1${u}` });
}

async function handler(event, { env = process.env, fetchFn = fetch } = {}) {
  if (event.httpMethod !== "POST") return reply(405, { ok: false });
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return reply(500, { ok: false, error: "Uploads aren't set up yet. Try again later." });
  let b;
  try { b = JSON.parse(event.body || "{}"); } catch (_) { return reply(400, { ok: false, error: "Bad request." }); }

  // Families watch their own session recordings from their family page (Dec 7, 2026). The family
  // page's own 48-character link code stands in for a sign-in, and only opens that booking's files.
  if (b.action === "family_open") {
    const tok = typeof b.token === "string" && /^[0-9a-f]{48}$/.test(b.token) ? b.token : null;
    const fpid = typeof b.payment_id === "string" && UUID_RE.test(b.payment_id) ? b.payment_id : null;
    if (!tok || !fpid) return reply(400, { ok: false, error: "Bad request." });
    const path = await rpc("portal_family_record_path", { p_token: tok, p_payment: fpid }, SUPABASE_ANON_KEY, fetchFn);
    return signed(path, key, fetchFn);
  }

  const h = event.headers || {};
  const auth = String(h.authorization || h.Authorization || "");
  if (!/^Bearer [A-Za-z0-9._-]{20,}$/.test(auth)) return reply(401, { ok: false, error: "Log in again, then try once more." });
  const jwt = auth.slice(7);
  const pid = typeof b.payment_id === "string" && UUID_RE.test(b.payment_id) ? b.payment_id : null;
  if (!pid) return reply(400, { ok: false, error: "Bad request." });

  if (b.action === "open") {
    const path = await rpc("portal_record_path", { p_payment: pid }, jwt, fetchFn);
    return signed(path, key, fetchFn);
  }

  if (b.action !== "sign") return reply(400, { ok: false, error: "Bad request." });
  const name = String(b.name || "").replace(/[\r\n\\/]+/g, " ").trim().slice(0, 200);
  const ext = ((name.match(/\.([A-Za-z0-9]{1,5})$/) || [])[1] || "").toLowerCase();
  const kind = TYPES[ext];
  if (!kind) return reply(200, { ok: false, error: "Upload the Meet recording (MP4) or transcript (PDF, Word, TXT or VTT)." });
  const can = await rpc("portal_record_can_upload", { p_payment: pid }, jwt, fetchFn);
  if (!can || !can.ok) return reply(200, { ok: false, error: (can && can.error) || "You can't add a recording for this session." });
  const path = `${pid}/${crypto.randomUUID()}.${ext}`;
  const res = await fetchFn(`${SUPABASE_URL}/storage/v1/object/upload/sign/session-records/${encPath(path)}`, {
    method: "POST", headers: svcHeaders(key, { "Content-Type": "application/json" }), body: "{}" });
  const j = res.ok ? await res.json() : null;
  const url = j && j.url;
  if (!url) return reply(502, { ok: false, error: "The upload didn't start. Try again in a minute." });
  return reply(200, { ok: true, path, kind, upload_url: `${SUPABASE_URL}/storage/v1${url}` });
}

exports.handler = (event) => handler(event);
exports._handler = handler;
