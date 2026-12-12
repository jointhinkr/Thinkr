// AI check for Thinkr chat (Dec 5, 2026, Cami: "an ai moderator to make sure theres no funny biz or phone
// numbers or emails being shared").
//
// The database already blocks phone numbers, emails, links and handles with a pattern check before a message
// is delivered. This adds a second look by Claude Haiku at each message, with the few messages before it for
// context, and at PDFs, photos and text files people share. Anything it flags is held: the other person
// stops seeing it, the sender sees that the Thinkr team is checking it, and it shows first in Admin, where an
// admin confirms the flag (it stays hidden) or dismisses it (it shows again). The Thinkr team gets an email.
//
// Turns on when ANTHROPIC_API_KEY is set in Netlify. Without it, nothing is checked and messages stay unchecked,
// so the last two days get checked once the key is added. Needs SUPABASE_SERVICE_ROLE_KEY.
// No student, parent or tutor name, email or phone goes to the AI: only the message text, the file and roles.

const Anthropic = require("@anthropic-ai/sdk");

const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const MODEL = "claude-haiku-5-5";
const FROM = "Thinkr <hello@thinkr.social>";
const TEAM = "jointhinkr@gmail.com";
const ADMIN_CHAT = "https://thinkr.social/portal/?for=admin#messages";
const AI_FILE_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp", "image/gif", "text/plain"]);

const SYSTEM = `You check messages in a private chat on Thinkr, a tutoring network. The chat is between a student (often under 18) or the student's parent, and a student tutor (a high school or college student). The Thinkr team reads every chat.

Thinkr's rules for this chat:
- No contact details or ways to talk outside Thinkr: phone numbers, emails, social media handles or usernames, gaming tags, home or school addresses, meeting links other than Google Meet. This includes hidden forms, such as digits written as words, numbers split up with spaces or across messages, "at" and "dot" for an email, or "find me on" a named app.
- No moving lessons or payment outside Thinkr: no paying directly, cash, payment apps, or offers to tutor for less without Thinkr.
- No meeting in person.
- Nothing inappropriate between a tutor and a student: no romantic or sexual content, no requests for photos of the person, no asking for secrets, no pressure, no personal questions that have nothing to do with tutoring.
- No bullying, insults, threats, hate, or content about hurting oneself or others.

Do not flag normal tutoring: homework, class material, math with numbers, page and problem numbers, dates and times for Thinkr sessions, grades, teacher and class names, the name of the student's school, Google Meet links (meet.google.com) for Thinkr sessions, which is how Thinkr sessions happen, friendly small talk, and links or files that are just class material shared on Thinkr. When a message is clearly fine, do not flag it.

You judge only the message marked NEW (and its attached file, if any). Earlier messages are context, for example a phone number split across several messages.

Answer with flag true or false, and a short reason a moderator can read in a few words, such as "a phone number written in words" or "asks to pay outside Thinkr". Use an empty reason when flag is false.`;

const FORMAT = {
  type: "json_schema",
  schema: {
    type: "object",
    properties: { flag: { type: "boolean" }, reason: { type: "string" } },
    required: ["flag", "reason"],
    additionalProperties: false,
  },
};

function svcHeaders(env, extra) {
  return { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, ...(extra || {}) };
}
async function rest(env, path, opts = {}, fetchFn = fetch) {
  const res = await fetchFn(`${SUPABASE_URL}/rest/v1/${path}`, { ...opts, headers: svcHeaders(env, { "Content-Type": "application/json", ...(opts.headers || {}) }) });
  if (!res.ok) throw new Error("Supabase " + res.status);
  const t = await res.text();
  return t ? JSON.parse(t) : null;
}
const who = (m) => (m.sender === "family" ? (m.sender_role === "student" ? "Student" : m.sender_role === "parent" ? "Parent" : "Student or parent") : m.sender === "tutor" ? "Tutor" : "Thinkr team");
const clip = (s, n) => String(s == null ? "" : s).slice(0, n);

async function fileBlock(env, m, fetchFn) {
  if (!m.file_path || !AI_FILE_TYPES.has(m.file_kind)) return null;
  const res = await fetchFn(`${SUPABASE_URL}/storage/v1/object/session-files/${m.file_path.split("/").map(encodeURIComponent).join("/")}`, { headers: svcHeaders(env) });
  if (!res.ok) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length || buf.length > 4 * 1024 * 1024) return null;
  if (m.file_kind === "text/plain") return { type: "text", text: `Attached text file:\n${clip(buf.toString("utf8"), 20000)}` };
  if (m.file_kind === "application/pdf") return { type: "document", source: { type: "base64", media_type: "application/pdf", data: buf.toString("base64") } };
  return { type: "image", source: { type: "base64", media_type: m.file_kind, data: buf.toString("base64") } };
}

async function judge(client, env, m, before, fetchFn) {
  const lines = before.map((b) => `${who(b)}: ${clip(b.body, 600)}`);
  const text = [
    lines.length ? "Earlier messages in this chat, oldest first:\n" + lines.join("\n") : "There are no earlier messages.",
    "",
    `NEW message from the ${who(m).toLowerCase()}:`,
    clip(m.body, 2000),
    m.file_path ? `\nThe message has a file named "${clip(m.file_name, 200)}"${AI_FILE_TYPES.has(m.file_kind) ? ", attached below." : " that you can't open; judge its name only."}` : "",
  ].join("\n");
  const content = [{ type: "text", text }];
  const fb = await fileBlock(env, m, fetchFn).catch(() => null);
  if (fb) content.push(fb);
  const res = await client.messages.create({
    model: MODEL, max_tokens: 400,
    output_config: { effort: "low", format: FORMAT },
    system: SYSTEM,
    messages: [{ role: "user", content }],
  });
  if (res.stop_reason !== "end_turn") throw new Error("stop " + res.stop_reason);
  const out = JSON.parse(res.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
  return { flag: out.flag === true, reason: clip(String(out.reason || "").replace(/[\r\n]+/g, " ").trim(), 140) || "flagged by the AI check" };
}

async function alertTeam(env, m, reason, fetchFn) {
  if (!env.RESEND_API_KEY) return;
  const text = [
    "The AI check held a Thinkr chat message for you to look at.", "",
    `From: the ${who(m).toLowerCase()}`, `Why: ${reason}`, "",
    `Open Messages in Admin to confirm the flag (the message stays hidden) or dismiss it (it shows again): ${ADMIN_CHAT}`,
  ].join("\n");
  await fetchFn("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [TEAM], subject: "A Thinkr chat message is waiting for you", text }),
  }).catch(() => {});
}

// Checks up to `limit` unchecked messages from the last two days, stopping before `budgetMs` runs out.
async function moderateBatch(env, { limit = 5, budgetMs = 8000, fetchFn = fetch, client } = {}) {
  const started = Date.now();
  if (!env.ANTHROPIC_API_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) return { checked: 0, flagged: 0, off: true };
  const since = new Date(Date.now() - 2 * 86400000).toISOString();
  const todo = await rest(env, `thinkr_chat?select=id,request_id,sender,sender_role,body,file_path,file_name,file_kind,created_at&ai_checked_at=is.null&blocked=is.false&sender=neq.admin&created_at=gte.${since}&order=id.asc&limit=${limit}`, {}, fetchFn);
  const ai = client || new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 15000, maxRetries: 1 });
  let checked = 0, flagged = 0;
  for (const m of todo || []) {
    if (Date.now() - started > budgetMs) break;
    // Claim it so two runs don't check the same message.
    const now = new Date().toISOString();
    const got = await rest(env, `thinkr_chat?id=eq.${m.id}&ai_checked_at=is.null`, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ ai_checked_at: now }) }, fetchFn);
    if (!got || !got.length) continue;
    try {
      const before = await rest(env, `thinkr_chat?select=sender,sender_role,body&request_id=eq.${m.request_id}&id=lt.${m.id}&blocked=is.false&order=id.desc&limit=8`, {}, fetchFn);
      const v = await judge(ai, env, m, (before || []).reverse(), fetchFn);
      checked++;
      if (v.flag) {
        flagged++;
        await rest(env, `thinkr_chat?id=eq.${m.id}`, { method: "PATCH", body: JSON.stringify({ ai_flag: v.reason, flag_status: "open" }) }, fetchFn);
        await alertTeam(env, m, v.reason, fetchFn);
      }
    } catch (e) {
      console.log("chat-moderation error", m.id, e && (e.status || e.message));
      // Let a later run try again.
      await rest(env, `thinkr_chat?id=eq.${m.id}`, { method: "PATCH", body: JSON.stringify({ ai_checked_at: null }) }, fetchFn).catch(() => {});
    }
  }
  return { checked, flagged };
}

module.exports = { moderateBatch, judge, SYSTEM };
