// "Email tutors" in Admin: tells active tutors about one open request. Only a signed-in portal
// admin can use it: the request and tutor list are read with the admin's own session, and the
// tables only let admins read them. Needs RESEND_API_KEY in Netlify's environment variables.
const { alertTutors, SUPABASE_URL, SUPABASE_ANON_KEY } = require("../lib/tutor-alert");

const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Use POST." });
  const jwt = String(event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
  let id;
  try { id = JSON.parse(event.body || "{}").id; } catch (_) {}
  if (!jwt || !/^[0-9a-f-]{36}$/.test(String(id || ""))) return json(400, { error: "Missing request or sign-in." });
  const key = process.env.RESEND_API_KEY;
  if (!key) return json(500, { error: "Email isn't set up on the site yet (RESEND_API_KEY is missing)." });
  try {
    const admin = await fetch(`${SUPABASE_URL}/rest/v1/rpc/is_portal_admin`, {
      method: "POST", headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" }, body: "{}",
    });
    if (!admin.ok || (await admin.json()) !== true) return json(403, { error: "Only Thinkr admins can do this." });
    const out = await alertTutors({ requestId: id, bearer: jwt, resendKey: key });
    return json(out.ok ? 200 : 400, out);
  } catch (err) {
    console.log("Tutor alert failed:", err && err.message);
    return json(502, { error: "Couldn't email the tutors." });
  }
};
