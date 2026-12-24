// Once a day, Thinky reads any Made by Thinkr guide that was added or replaced (scheduled in netlify.toml).
const { readGuides } = require("../lib/read-guides");
exports.handler = async () => {
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY; if (!service) return { statusCode: 200, body: "" };
  try { const r = await readGuides({ service, ms: 15000 }); if (r.read || r.failed) console.log("thinky-read-daily", JSON.stringify(r)); } catch (e) { console.log("thinky-read-daily:", e.message); }
  return { statusCode: 200, body: "" };
};
