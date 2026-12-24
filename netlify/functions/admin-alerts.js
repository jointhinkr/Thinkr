// Every 5 minutes: emails the Thinkr team about new applications, accounts, booking requests and payments
// (see ../lib/admin-alerts.js). The address is set in Admin under Alert emails.
const { runAlerts, runSafety } = require("../lib/admin-alerts");

exports.handler = async () => {
  const safety = await runSafety(process.env).catch((e) => ({ error: String(e && e.message) }));
  const out = await runAlerts(process.env).catch((e) => ({ error: String(e && e.message) }));
  console.log("admin-alerts", JSON.stringify({ ...out, safety }));
  return { statusCode: 200, body: "" };
};
