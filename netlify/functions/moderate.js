// Every 5 minutes: anything the ping after a post missed (scheduled in netlify.toml).
const { runChecks } = require("../lib/mod-check");
const { runSafety } = require("../lib/admin-alerts");
exports.handler = async () => {
  await runChecks(process.env, { limit: 8, ms: 20000, after: () => runSafety(process.env) }).catch((e) => console.log("moderate", e.message));
  return { statusCode: 200, body: "" };
};
