// Free sample worksheet (Dec 9, 2026). GET /free-worksheet opens the one Made by Thinkr guide that Thinkr
// chose to give away, with no account. It sends the visitor to a link that works for 10 minutes.
// Only ids listed in FREE can open, and only while the guide is still Made by Thinkr and approved.
// Needs SUPABASE_SERVICE_ROLE_KEY.
const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const { FREE_GUIDES: FREE } = require("../lib/guides"); // Right Triangles and Trig Study Guide (Honors), Geometry
const encPath = (p) => p.split("/").map(encodeURIComponent).join("/");
const sorry = (code) => ({ statusCode: code, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
  body: `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Free worksheet | Thinkr</title><p style="font:16px system-ui;max-width:520px;margin:60px auto;padding:0 16px">The free worksheet didn't open. Try again in a minute, or <a href="/study-guides/">see the study guides</a>.</p>` });

async function handler(event, { env = process.env, fetchFn = fetch } = {}) {
  if (event.httpMethod !== "GET" && event.httpMethod !== "HEAD") return { statusCode: 405, body: "" };
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return sorry(503);
  const id = FREE[0];
  const h = { apikey: key, Authorization: `Bearer ${key}` };
  try {
    const q = `${SUPABASE_URL}/rest/v1/study_items?id=eq.${id}&made_by_thinkr=is.true&status=eq.approved&select=file_path`;
    const r = await fetchFn(q, { headers: h });
    const rows = r.ok ? await r.json() : [];
    const path = rows && rows[0] && rows[0].file_path;
    if (typeof path !== "string" || !path) return sorry(404);
    const s = await fetchFn(`${SUPABASE_URL}/storage/v1/object/sign/study-bank/${encPath(path)}`, {
      method: "POST", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: 600 }) });
    const j = s.ok ? await s.json() : null;
    const signed = j && (j.signedURL || j.signedUrl);
    if (!signed) return sorry(502);
    return { statusCode: 302, headers: { Location: `${SUPABASE_URL}/storage/v1${signed}`, "Cache-Control": "no-store", "X-Robots-Tag": "noindex" }, body: "" };
  } catch (e) {
    console.log("free-worksheet", String(e && e.message));
    return sorry(502);
  }
}

exports.handler = (event) => handler(event);
exports._test = { handler, FREE };
