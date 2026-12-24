// The "Read new guides" button in the portal's Thinky training box. Admins only. Reads a few guides per call, and the page calls again until none are left.
const { json, whoIs, rpc } = require("../lib/plus-stripe"), { readGuides } = require("../lib/read-guides");
async function handler(event, { env = process.env, f = fetch } = {}) {
  if (event.httpMethod !== "POST") return json(405, { ok: false });
  const service = env.SUPABASE_SERVICE_ROLE_KEY; if (!service) return json(200, { ok: false, error: "This isn't set up yet." });
  try {
    const me = await whoIs(event, f); if (!me) return json(200, { ok: false, error: "Log in again." });
    await rpc("thinky_coach_admin", { p_class: null }, { auth: me.auth, f }); // fails unless this is an admin
    return json(200, { ok: true, ...(await readGuides({ service, f, ms: 6000 })) });
  } catch (e) { console.log("thinky-read:", e.message); return json(200, { ok: false, error: "The guides couldn't be read. Try again in a minute." }); }
}
exports.handler = (event) => handler(event);
exports._handler = handler;
