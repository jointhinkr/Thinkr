// Every 5 minutes: the AI check on new Thinkr chat messages and files (see ../lib/chat-moderation.js).
// Off until ANTHROPIC_API_KEY is set in Netlify.
const { moderateBatch } = require("../lib/chat-moderation");

exports.handler = async () => {
  const out = await moderateBatch(process.env, { limit: 12, budgetMs: 22000 }).catch((e) => ({ error: String(e && e.message) }));
  console.log("chat-moderate", JSON.stringify(out));
  return { statusCode: 200, body: "" };
};
