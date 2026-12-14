// Files in Thinkr chat (Dec 5, 2026): notes, practice tests and homework, private to one session.
// POST JSON:
//   { action: "upload", token | request_id, name, data (base64), body } stores the file in the private
//     session-files bucket and sends it as a chat message. The database checks who may send (paid session,
//     agreement, chat rules, not paused) with the caller's own sign-in or family page link.
//   { action: "open", token | request_id, id } returns a link to the file that works for 5 minutes, only for
//     someone who can see that message.
// Needs SUPABASE_SERVICE_ROLE_KEY.
const crypto = require("crypto");

const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFubmpqdnh4cGZreHF6em53bGN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEwNDU1NzMsImV4cCI6MjA5NjYyMTU3M30.UZ_K_WFRf5ceplC1k6CqDJiY2zFpxVwKMbi9G2cTDAM";
const MAX = 4 * 1024 * 1024;
const TYPES = {
  pdf: "application/pdf", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", txt: "text/plain",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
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

// The file's first bytes must match its type.
function looksRight(ext, buf) {
  const s = buf.subarray(0, 12);
  if (ext === "pdf") return s.toString("latin1", 0, 5) === "%PDF-";
  if (ext === "png") return s[0] === 0x89 && s.toString("latin1", 1, 4) === "PNG";
  if (ext === "jpg" || ext === "jpeg") return s[0] === 0xff && s[1] === 0xd8;
  if (ext === "gif") return s.toString("latin1", 0, 4) === "GIF8";
  if (ext === "webp") return s.toString("latin1", 0, 4) === "RIFF" && s.toString("latin1", 8, 12) === "WEBP";
  if (ext === "docx" || ext === "pptx") return s[0] === 0x50 && s[1] === 0x4b;
  if (ext === "txt") return !buf.includes(0);
  return false;
}

async function handler(event, { env = process.env, fetchFn = fetch } = {}) {
  if (event.httpMethod !== "POST") return reply(405, { ok: false });
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return reply(500, { ok: false, error: "Files aren't set up yet. Try again later." });
  let b;
  try { b = JSON.parse(event.body || "{}"); } catch (_) { return reply(400, { ok: false, error: "Bad request." }); }
  const h = event.headers || {};
  const auth = String(h.authorization || h.Authorization || "");
  const jwt = /^Bearer [A-Za-z0-9._-]{20,}$/.test(auth) ? auth.slice(7) : SUPABASE_ANON_KEY;
  const token = typeof b.token === "string" && /^[0-9a-f]{48}$/.test(b.token) ? b.token : null;
  const reqId = !token && typeof b.request_id === "string" && UUID_RE.test(b.request_id) ? b.request_id : null;
  if (!token && !reqId) return reply(400, { ok: false, error: "This chat is not open." });

  if (b.action === "open") {
    const id = Number(b.id);
    if (!Number.isSafeInteger(id) || id < 1) return reply(400, { ok: false, error: "Bad request." });
    const path = await rpc("portal_chat_file", { p_request: reqId, p_token: token, p_id: id }, jwt, fetchFn);
    if (typeof path !== "string" || !path) return reply(404, { ok: false, error: "That file isn't available." });
    const res = await fetchFn(`${SUPABASE_URL}/storage/v1/object/sign/session-files/${encPath(path)}`, {
      method: "POST", headers: svcHeaders(key, { "Content-Type": "application/json" }), body: JSON.stringify({ expiresIn: 300 }) });
    const j = res.ok ? await res.json() : null;
    const signed = j && (j.signedURL || j.signedUrl);
    if (!signed) return reply(502, { ok: false, error: "That file didn't open. Try again." });
    return reply(200, { ok: true, url: `${SUPABASE_URL}/storage/v1${signed}` });
  }

  if (b.action !== "upload") return reply(400, { ok: false, error: "Bad request." });
  const name = String(b.name || "").replace(/[\r\n\\/]+/g, " ").trim().slice(0, 200);
  const ext = (name.match(/\.([A-Za-z0-9]{1,5})$/) || [])[1];
  const kind = ext && TYPES[ext.toLowerCase()];
  if (!kind) return reply(200, { ok: false, error: "Send a PDF, a photo (JPG, PNG, WebP or GIF), a Word or PowerPoint file, or a text file." });
  let buf;
  try { buf = Buffer.from(String(b.data || ""), "base64"); } catch (_) { buf = Buffer.alloc(0); }
  if (!buf.length) return reply(200, { ok: false, error: "That file is empty." });
  if (buf.length > MAX) return reply(200, { ok: false, error: "Files can be up to 4 MB." });
  if (!looksRight(ext.toLowerCase(), buf)) return reply(200, { ok: false, error: "That file doesn't look like a " + ext.toUpperCase() + " file." });
  const body = String(b.body || "").trim().slice(0, 2000);

  const can = await rpc("portal_chat_can_send", { p_request: reqId, p_token: token }, jwt, fetchFn);
  if (!can || !can.ok || !UUID_RE.test(String(can.request_id || ""))) return reply(200, { ok: false, error: (can && can.error) || "This chat is not open." });
  const path = `${can.request_id}/${crypto.randomUUID()}.${ext.toLowerCase()}`;
  const up = await fetchFn(`${SUPABASE_URL}/storage/v1/object/session-files/${encPath(path)}`, {
    method: "POST", headers: svcHeaders(key, { "Content-Type": kind, "x-upsert": "false" }), body: buf });
  if (!up.ok) return reply(502, { ok: false, error: "That file didn't upload. Try again in a minute." });
  const sent = await rpc("portal_chat_send3", { p_request: reqId, p_token: token, p_body: body, p_file: { path, name, size: buf.length, kind }, p_email: b.email === true }, jwt, fetchFn);
  if (!sent || (!sent.ok && !sent.blocked)) {
    await fetchFn(`${SUPABASE_URL}/storage/v1/object/session-files/${encPath(path)}`, { method: "DELETE", headers: svcHeaders(key) }).catch(() => {});
    return reply(200, { ok: false, error: (sent && sent.error) || "That didn't send. Try again in a minute." });
  }
  return reply(200, sent);
}

exports.handler = (event) => handler(event);
exports._handler = handler;
