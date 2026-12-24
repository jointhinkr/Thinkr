// First time in Thinky (Dec 27, 2026): who uses the account. For anyone under 18, a parent gets an email with their own page to turn
// Thinky off. Thinky doesn't open for that student until the email has gone out.
const crypto = require("crypto");
const { SITE, json, whoIs, rpc } = require("../lib/plus-stripe");
const mail = require("../lib/offer-mail");

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
function parentEmail(own, url) {
  return mail.render({ hi: "Hi,", lines: [
    own ? "Your child can now use Thinky on your Thinkr account." : "A student who listed you as their parent just started using Thinky on Thinkr.",
    "Thinky is an AI study buddy for schoolwork. It gives hints before answers, it won't write essays or take tests, and it always says it's an AI. If a student writes that they might be in danger, it shows real help lines and tells our team.",
    "You can turn Thinky off for this account any time, and only you or our team can turn it back on. Keep this email, because the button below is your switch.",
    "To answer questions, what the student types is sent to Anthropic, the company that makes the AI. We don't send their name, email or school. Our team reads some questions, with names taken out, to make Thinky better. Chats are deleted from Thinkr after 30 days."],
    after: [own ? "Questions? Just reply to this email." : "Not a parent of a student on Thinkr? You can ignore this email, or reply and we'll fix it."],
    button: { label: "See Thinky's on and off switch", url } });
}

async function handler(event, { env = process.env, f = fetch, send = mail.send } = {}) {
  if (event.httpMethod !== "POST") return json(405, { ok: false });
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service || !env.RESEND_API_KEY) return json(200, { ok: false, error: "Thinky isn't ready yet. Try again later." });
  let b; try { b = JSON.parse(event.body || "{}"); } catch { return json(400, { ok: false }); }
  try {
    const me = await whoIs(event, f);
    if (!me) return json(200, { ok: false, error: "Please log in again." });
    const now = await rpc("thinky_me", {}, { auth: me.auth, f });
    if (!now.open) return json(200, { ok: false, error: "Thinky isn't open yet." });
    if (now.who) return json(200, { ok: true });
    const who = String(b.who || "");
    if (who === "adult") { await rpc("thinky_setup", { p_uid: me.id, p_who: "adult", p_parent: null, p_token: null }, { service, f }); return json(200, { ok: true }); }
    if (who !== "teen" && who !== "parent") return json(200, { ok: false, error: "Pick who uses this account." });
    const to = who === "parent" ? me.email : String(b.parent || "").trim().toLowerCase();
    if (!EMAIL.test(to) || to.length > 160) return json(200, { ok: false, error: "Add your parent's email." });
    if (who === "teen" && to === me.email) return json(200, { ok: false, error: "That's this account's email. Add your parent's email instead." });
    const token = crypto.randomBytes(32).toString("base64url");
    const sent = await send(env.RESEND_API_KEY, to, "Your on and off switch for Thinky, Thinkr's AI study buddy", parentEmail(who === "parent", `${SITE}/thinky-parent/#${token}`));
    if (!sent.ok) return json(200, { ok: false, error: "That email didn't go through. Check the address and try again." });
    await rpc("thinky_setup", { p_uid: me.id, p_who: who, p_parent: to, p_token: token }, { service, f });
    return json(200, { ok: true, sent: true });
  } catch (e) {
    console.log("Thinky setup failed:", e.message);
    return json(200, { ok: false, error: "That didn't go through. Try again in a minute." });
  }
}
exports.handler = (event) => handler(event);
exports._handler = handler;
exports._test = { parentEmail };
