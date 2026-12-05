// The chat page pings this right after someone sends a message, so the AI check runs within seconds
// instead of waiting for the 5-minute run (chat-moderate.js). It only checks messages nobody has checked yet.
const { moderateBatch } = require("../lib/chat-moderation");

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "" };
  const out = await moderateBatch(process.env, { limit: 3, budgetMs: 7000 }).catch(() => ({ checked: 0 }));
  return { statusCode: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify({ ok: true, checked: out.checked || 0 }) };
};
