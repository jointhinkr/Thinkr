// After-session feedback email to the tutor (Dec 5, 2026, Cami's ask). Runs every hour (netlify.toml).
//
// For each session that ended a few hours ago, it emails the tutor:
//  - the student's emoji and one-line compliment, if they left one,
//  - with AI turned on by both the tutor (portal) and the family (agreement or family page): kind,
//    specific, constructive feedback written by Claude Haiku from the tutor's session notes, the
//    student's feedback and, once Google Meet transcripts are set up, the transcript and talk time.
// Star ratings and the student's longer note are private to the Thinkr team (Cami's rule). They can
// shape the AI's feedback, but the email never shows them or quotes the note.
//
// Needs SUPABASE_SERVICE_ROLE_KEY and RESEND_API_KEY. ANTHROPIC_API_KEY turns on the AI part.
// GOOGLE_SERVICE_ACCOUNT_JSON and GOOGLE_MEET_USER turn on transcripts (see ../lib/meet-transcript.js).
// No student name, email or phone goes to the AI.

const Anthropic = require("@anthropic-ai/sdk");
const { sessionTranscript } = require("../lib/meet-transcript");

const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const FROM = "Thinkr <hello@thinkr.social>";
const REPLY_TO = "jointhinkr@gmail.com";
const MODEL = "claude-haiku-5-5";
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const MAX_PER_RUN = 6;

const SYSTEM = `You write feedback for a student tutor at Thinkr, a tutoring network where high school and college students tutor younger students online in classes they took recently. The feedback goes to the tutor by email after one session.

Tone: warm and encouraging, like a good coach who wants them to succeed, and also honest and useful. Every point must be specific to this session.

Use only the material given: the tutor's own session notes, the student's feedback and, when given, the session transcript with talk-time numbers. Never invent details. If the material is thin, say less.

When there is a transcript, look at:
- talk time: in a good session the student talks and works a fair share, not only the tutor,
- how the tutor answered the student's questions and checked that the student understood,
- whether the tutor asked questions that made the student think, instead of only explaining,
- patience, kindness and encouragement.

Privacy:
- Never mention star ratings or any score, and never quote or closely repeat the student's private note. You may let them guide what you say.
- Never use the student's name. Say "your student".
- If you quote the transcript, quote at most 8 words.

Write:
- went_well: 1 to 3 short sentences, each a specific thing the tutor did well.
- try_next: 1 or 2 short sentences, each one concrete thing to try next session, framed as an idea, not a criticism.
- next_session: one sentence with an idea for the next session, from the notes or transcript. Empty string if there is nothing to go on.

Style: plain, friendly sentences. Speak to the tutor as "you". No dashes of any kind, no emoji, no exclamation marks, no slang, no hype words (amazing, incredible, passionate, journey, unlock, empower, elevate, thrive), and never the pattern "it's not X, it's Y". Do not mention AI or Thinkr's rules.`;

const FORMAT = {
  type: "json_schema",
  schema: {
    type: "object",
    properties: {
      went_well: { type: "array", items: { type: "string" } },
      try_next: { type: "array", items: { type: "string" } },
      next_session: { type: "string" },
    },
    required: ["went_well", "try_next", "next_session"],
    additionalProperties: false,
  },
};

const esc = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const str = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const first = (n) => str(n, 40).split(/\s+/)[0] || "there";

function dayText(iso) {
  return new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" });
}

function tidy(s, max) {
  let t = String(s || "").replace(/\s*[‒-―−]\s*/g, ", ").replace(/\s+-\s+/g, ", ").replace(/!/g, ".").replace(/\s+/g, " ").trim();
  if (t.length > max) {
    const cut = t.slice(0, max);
    const end = cut.lastIndexOf(". ");
    t = end > max * 0.5 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "");
  }
  return t;
}

function hasNote(n) { return !!(n && (str(n.covered, 1) || str(n.next_steps, 1) || str(n.upcoming, 1))); }

// What to do with one due session: "wait" (try again next hour), "skip" (nothing to send, stop trying),
// or "send". Families get about a day to rate before a notes-only email goes out.
function decide(it, transcript) {
  const review = it.review, note = hasNote(it.tutor_note), h = Number(it.hours_since) || 0;
  if (transcript && it.ai_ok) return h >= 3 || review ? "send" : "wait";
  const aiPossible = it.ai_ok && (review || note);
  const templatePossible = !!(review && (review.compliment || review.emoji));
  if (!aiPossible && !templatePossible) return h >= 48 ? "skip" : "wait";
  if (review && note) return "send";
  return h >= 20 ? "send" : "wait";
}

function aiPrompt(it, tr) {
  const n = it.tutor_note || {}, r = it.review || {};
  const lines = [`Class: ${str(it.course, 200)}`, `Session length: ${Number(it.minutes) || 60} minutes`];
  if (hasNote(n)) {
    lines.push("The tutor's own session notes:");
    if (str(n.covered, 1)) lines.push(`- What we covered: ${str(n.covered, 1500)}`);
    if (str(n.next_steps, 1)) lines.push(`- Next steps: ${str(n.next_steps, 1000)}`);
    if (str(n.upcoming, 1)) lines.push(`- Coming up for the student: ${str(n.upcoming, 600)}`);
  } else lines.push("The tutor didn't write session notes.");
  if (it.review) {
    lines.push(`The student's feedback (private, never mention or quote it): ${r.stars} out of 5 stars.`);
    if (r.compliment) lines.push(`The student's public compliment, which the tutor will see: "${str(r.compliment, 160)}"`);
    if (r.note) lines.push(`The student's private note: "${str(r.note, 1000)}"`);
  } else lines.push("The student hasn't left feedback.");
  if (tr) {
    lines.push(`Talk time: ${tr.tutor_share != null ? `tutor ${tr.tutor_share}%, student ${tr.student_share}%` : "not sure which speaker was the tutor"}, about ${tr.minutes_talking} minutes of talking.`);
    if (tr.tutor_questions != null) lines.push(`Questions asked: tutor ${tr.tutor_questions}, student ${tr.student_questions}.`);
    lines.push("Transcript:", tr.transcript);
  }
  return lines.join("\n");
}

async function aiFeedback(it, tr, env) {
  if (!env.ANTHROPIC_API_KEY || !it.ai_ok) return null;
  try {
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 20000, maxRetries: 1 });
    const res = await client.messages.create({
      model: MODEL, max_tokens: 2000,
      output_config: { effort: "medium", format: FORMAT },
      system: SYSTEM,
      messages: [{ role: "user", content: aiPrompt(it, tr) }],
    });
    if (res.stop_reason !== "end_turn") return null;
    const out = JSON.parse(res.content.filter((b) => b.type === "text").map((b) => b.text).join(""));
    const list = (a, n) => (Array.isArray(a) ? a : []).map((x) => tidy(x, 300)).filter((x) => x.length > 10).slice(0, n);
    const fb = { went_well: list(out.went_well, 3), try_next: list(out.try_next, 2), next_session: tidy(out.next_session, 300) };
    return fb.went_well.length || fb.try_next.length ? fb : null;
  } catch (e) {
    console.log("session-feedback ai error", e && (e.status || e.name));
    return null;
  }
}

// Builds the email. fb: AI feedback or null. tr: transcript summary or null.
function buildEmail(it, fb, tr) {
  const name = first(it.tutor_first_name), course = str(it.course, 200) || "tutoring", day = dayText(it.session_at);
  const r = it.review || {};
  const compliment = r.compliment ? str(r.compliment, 160) : "";
  const emoji = r.emoji || "";
  const subject = fb ? `Feedback on your ${course} session` : `Your student sent you a note`;
  const kind = compliment || emoji
    ? (compliment ? `Your student ${emoji ? `sent you a ${emoji} and ` : ""}wrote: "${compliment}"` : `Your student sent you a ${emoji}.`)
    : "";
  const talk = tr && tr.tutor_share != null ? `Talk time: you talked about ${tr.tutor_share}% of the session and your student about ${tr.student_share}%.` : "";
  const sources = [tr ? "the session transcript" : "", hasNote(it.tutor_note) ? "your session notes" : "", it.review ? "your student's feedback" : ""].filter(Boolean);
  const srcText = sources.length > 1 ? sources.slice(0, -1).join(", ") + " and " + sources[sources.length - 1] : sources[0] || "";
  const offer = !it.tutor_ai ? "Want more detailed feedback after your sessions? Turn on AI session feedback in your Thinkr portal, on the Kind words card. It stays off unless you turn it on." : "";

  const text = [
    `Hi ${name},`, "",
    fb ? `Here's some feedback on your ${course} session on ${day}.` : `Thanks for your ${course} session on ${day}.`,
    ...(kind ? ["", kind] : []),
    ...(talk ? ["", talk] : []),
    ...(fb && fb.went_well.length ? ["", "What went well", ...fb.went_well.map((x) => "- " + x)] : []),
    ...(fb && fb.try_next.length ? ["", "Ideas to try next time", ...fb.try_next.map((x) => "- " + x)] : []),
    ...(fb && fb.next_session ? ["", "For your next session", fb.next_session] : []),
    ...(fb ? ["", `This feedback was written with AI from ${srcText}, to help you keep growing as a tutor. This email is just for you.`] : []),
    ...(offer ? ["", offer] : []),
    "", "Questions? Just reply to this email.", "", "The Thinkr team", "https://thinkr.social",
  ].join("\n");

  const li = (a) => `<ul style="margin:6px 0 0;padding-left:20px">${a.map((x) => `<li style="margin:0 0 4px">${esc(x)}</li>`).join("")}</ul>`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<p>Hi ${esc(name)},</p>
<p>${fb ? `Here's some feedback on your ${esc(course)} session on ${esc(day)}.` : `Thanks for your ${esc(course)} session on ${esc(day)}.`}</p>
${kind ? `<p style="background:#F3F4F8;border-radius:12px;padding:12px 16px">${esc(kind)}</p>` : ""}
${talk ? `<p>${esc(talk)}</p>` : ""}
${fb && fb.went_well.length ? `<p style="margin:18px 0 0"><strong>What went well</strong></p>${li(fb.went_well)}` : ""}
${fb && fb.try_next.length ? `<p style="margin:18px 0 0"><strong>Ideas to try next time</strong></p>${li(fb.try_next)}` : ""}
${fb && fb.next_session ? `<p style="margin:18px 0 0"><strong>For your next session</strong><br>${esc(fb.next_session)}</p>` : ""}
${fb ? `<p style="color:#555866;font-size:13px;margin-top:18px">This feedback was written with AI from ${esc(srcText)}, to help you keep growing as a tutor. This email is just for you.</p>` : ""}
${offer ? `<p>${esc(offer)}</p>` : ""}
<p>Questions? Just reply to this email.</p>
<p>The Thinkr team<br><a href="https://thinkr.social">thinkr.social</a></p>
</div>`;
  return { subject, text, html };
}

async function rpc(name, body, key, fetchFn) {
  const res = await fetchFn(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(body || {}),
  });
  if (!res.ok) throw new Error(name + " " + res.status);
  return res.json();
}

async function run({ env, fetchFn, deps } = {}) {
  env = env || process.env;
  fetchFn = fetchFn || fetch;
  const getTranscript = (deps && deps.sessionTranscript) || sessionTranscript;
  const getAi = (deps && deps.aiFeedback) || aiFeedback;
  const service = env.SUPABASE_SERVICE_ROLE_KEY, resend = env.RESEND_API_KEY;
  if (!service || !resend) return { ok: false, reason: "keys" };
  const due = await rpc("feedback_due", {}, service, fetchFn);
  const out = { sent: 0, skipped: 0, waiting: 0, failed: 0 };
  const started = Date.now();
  for (const it of (Array.isArray(due) ? due : []).slice(0, MAX_PER_RUN)) {
    if (Date.now() - started > 20000) break;
    if (!EMAIL_RE.test(String(it.tutor_email || ""))) { out.skipped++; continue; }
    const tr = it.ai_ok && env.ANTHROPIC_API_KEY ? await getTranscript({ link: it.meet_link, sessionAt: it.session_at, tutorFirst: it.tutor_first_name, env, fetchFn }) : null;
    const step = decide(it, tr);
    if (step === "wait") { out.waiting++; continue; }
    if (step === "skip") {
      await rpc("feedback_claim", { p_request: it.request_id, p_session_no: it.session_no, p_tutor: it.tutor_id, p_ai: false, p_transcript: false, p_skipped: true }, service, fetchFn);
      out.skipped++;
      continue;
    }
    const fb = await getAi(it, tr, env);
    const r = it.review || {};
    if (!fb && !(r.compliment || r.emoji)) {
      // AI was the only thing to send and it didn't work: try again next hour, up to two days.
      if ((Number(it.hours_since) || 0) < 48) { out.waiting++; continue; }
      await rpc("feedback_claim", { p_request: it.request_id, p_session_no: it.session_no, p_tutor: it.tutor_id, p_ai: false, p_transcript: false, p_skipped: true }, service, fetchFn);
      out.skipped++;
      continue;
    }
    const claimed = await rpc("feedback_claim", { p_request: it.request_id, p_session_no: it.session_no, p_tutor: it.tutor_id, p_ai: !!fb, p_transcript: !!(fb && tr), p_skipped: false }, service, fetchFn);
    if (claimed !== true) continue;
    const mail = buildEmail(it, fb, fb ? tr : null);
    const res = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resend}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [it.tutor_email], reply_to: REPLY_TO, subject: mail.subject, text: mail.text, html: mail.html }),
    });
    if (res.ok) out.sent++;
    else {
      out.failed++;
      await rpc("feedback_unclaim", { p_request: it.request_id, p_session_no: it.session_no }, service, fetchFn).catch(() => {});
    }
  }
  return { ok: true, ...out };
}

exports.handler = async () => {
  try {
    const out = await run();
    console.log("session-feedback", JSON.stringify(out));
    return { statusCode: 200, body: JSON.stringify(out) };
  } catch (e) {
    console.log("session-feedback failed", e && e.message);
    return { statusCode: 500, body: "{}" };
  }
};

exports._test = { decide, aiPrompt, buildEmail, run, tidy };
