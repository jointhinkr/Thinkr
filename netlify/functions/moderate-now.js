// An admin can also try a message ({try, kind}) or part of the practice set ({practice: 0}) with their login. That shows answers and changes nothing.
// Pages ping this right after someone posts, so the AI moderator answers within a second or two. It takes nothing from the page: the database knows what's waiting.
const { runChecks, tryIt } = require("../lib/mod-check");
const { runSafety } = require("../lib/admin-alerts");
exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "" };
  let b = {}; try { b = JSON.parse(event.body || "{}"); } catch (e) { /* the ping has no body */ }
  if (b.try || b.practice !== undefined) return tryIt(process.env, b, (event.headers || {}).authorization);
  const r = await runChecks(process.env, { limit: 5, ms: 6000, after: () => runSafety(process.env) }).catch((e) => { console.log("moderate-now", e.message); return {}; });
  return { statusCode: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify({ ok: true, checked: r.checked || 0 }) };
};
