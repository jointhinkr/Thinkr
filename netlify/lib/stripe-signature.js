// Checks that a webhook really came from Stripe. Same check stripe-webhook.js uses.
const crypto = require("crypto");
module.exports = function verify(raw, header, secret, tolerance = 600) {
  const parts = String(header || "").split(",").map((p) => p.trim().split("="));
  const t = (parts.find((p) => p[0] === "t") || [])[1];
  const sigs = parts.filter((p) => p[0] === "v1").map((p) => p[1]);
  if (!t || !sigs.length || !(Math.abs(Date.now() / 1000 - Number(t)) <= tolerance)) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${raw}`, "utf8").digest("hex");
  return sigs.some((s) => s && s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
};
