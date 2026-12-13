// Session reminder emails (Dec 5, 2026, Cami's ask). Runs every 5 minutes (netlify.toml).
//
// For every paid session it emails the tutor and the student or family the day before (20 to 26 hours
// ahead) and again about 30 minutes before, with the time in Eastern time and the Google Meet link. Each side
// is claimed in the database before sending, so a reminder goes out only once. The two sides get
// separate emails: the tutor sees the student's first name only, and the family sees the tutor's first
// name only. Nobody's email or phone is shown to the other side.
//
// Needs SUPABASE_SERVICE_ROLE_KEY and RESEND_API_KEY.
const { SUPABASE_URL, render, firstName, oneLine } = require("../lib/offer-mail");

const FROM = "Thinkr <hello@thinkr.social>";
const REPLY_TO = "jointhinkr@gmail.com";
const BOARD = "https://thinkr.social/portal/?for=tutor#board";
const ADMIN = "https://thinkr.social/portal/?for=admin";
const TEAM = "jointhinkr@gmail.com";
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const MEET_RE = /^https:\/\/meet\.google\.com\/[a-z0-9-]+$/i;

function timeText(iso) {
  return new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) + " Eastern time";
}
function dayText(iso) {
  return new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" });
}
const goodLink = (l) => (MEET_RE.test(String(l || "").trim()) ? String(l).trim() : "");

// soon: the 30-minute email. Otherwise the day-before one (Dec 12, after Anna's session: "we can never have that Google meet fiasco happen again").
const startLine = (s, who, soon) => soon
  ? `Your Thinkr session${who ? ` with ${who}` : ""} starts in about 30 minutes, at ${timeText(s.session_at)}.`
  : `Your Thinkr session${who ? ` with ${who}` : ""} is tomorrow, ${dayText(s.session_at)}, at ${timeText(s.session_at)}. Here's the Google Meet link so it's ready.`;

function tutorReminder(s, soon = true) {
  const link = goodLink(s.meet_link);
  const student = firstName(s.student_first_name);
  return render({
    hi: s.tutor_first_name ? `Hi ${firstName(s.tutor_first_name)},` : "Hi,",
    lines: [startLine(s, student, soon)],
    rows: [["Class", oneLine(s.course, 200)], ["When", `${dayText(s.session_at)} at ${timeText(s.session_at)}`], ["Google Meet", link || "on your session board"]],
    after: [link ? "Join a couple of minutes early so you're ready when your student arrives." : "The Meet link isn't set yet. Open your session board, and reply to this email if it's still missing.",
      "Record every session. Once you're in Meet, check for the red recording dot at the top. If it isn't there, start it yourself: on a computer, click Activities (or Meeting tools) at the bottom right, then Recording, then Start recording. If you can't find it, call or text Thinkr at (786) 828-4283 before you start teaching."],
    button: link ? { label: "Join Google Meet", url: link } : { label: "Open your session board", url: BOARD },
  });
}

function familyReminder(s, soon = true) {
  const link = goodLink(s.meet_link);
  const tutor = firstName(s.tutor_first_name);
  return render({
    hi: s.parent_name ? `Hi ${firstName(s.parent_name)},` : "Hi,",
    lines: [startLine(s, tutor, soon)],
    rows: [["Class", oneLine(s.course, 200)], ["When", `${dayText(s.session_at)} at ${timeText(s.session_at)}`], ["Google Meet", link || "on your family page"]],
    after: [link ? "Join from a computer or phone a couple of minutes early. You can also find the link on your family page." : "The Meet link will be on your family page. Reply to this email if you can't find it."],
    button: link ? { label: "Join Google Meet", url: link } : { label: "Open your family page", url: s.family_link },
  });
}

// Dec 13 (Cami: "Build the alert"): the Thinkr team hears when a paid session still has no Meet link,
// the day before and again about an hour before. No family or tutor email is in it.
function teamAlert(s) {
  const soon = s.side === "admin_hour";
  const student = firstName(s.student_first_name), tutor = firstName(s.tutor_first_name);
  return render({
    hi: "Hi,",
    lines: [`A paid session has no Google Meet link yet. It starts ${soon ? "within the hour" : "tomorrow"}, ${dayText(s.session_at)} at ${timeText(s.session_at)}.`],
    rows: [["Class", oneLine(s.course, 200)], ["Student", student || "not given"], ["Tutor", tutor || "not given"], ["Session", String(s.session_no || 1)]],
    after: ["Add the Meet link in Admin. The family and tutor emails send the link automatically once it's saved, as long as it's in before the 30-minute reminder."],
    button: { label: "Open Admin", url: ADMIN },
  });
}

async function rpc(name, body, key, fetchFn) {
  const res = await fetchFn(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  if (!res.ok) throw new Error(`${name} failed: ${res.status}`);
  return res.json();
}

async function sendMail(key, to, subject, body, fetchFn) {
  const res = await fetchFn("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject: oneLine(subject, 120), text: body.text, html: body.html }),
  });
  if (!res.ok) console.log("Reminder not sent. Resend status:", res.status);
  return res.ok;
}

// One side of one session: claim, send to each address, undo the claim if nothing went out.
async function remind(s, side, addresses, subject, body, keys, fetchFn) {
  const to = [...new Set(addresses.map((a) => String(a || "").trim().toLowerCase()).filter((a) => EMAIL_RE.test(a)))];
  if (!to.length) return 0;
  const claimed = await rpc("reminder_claim", { p_request: s.request_id, p_session_no: s.session_no, p_side: side }, keys.service, fetchFn);
  if (claimed !== true) return 0;
  let sent = 0;
  for (const a of to) if (await sendMail(keys.resend, a, subject, body, fetchFn)) sent++;
  if (!sent) await rpc("reminder_unclaim", { p_request: s.request_id, p_session_no: s.session_no, p_side: side }, keys.service, fetchFn).catch(() => {});
  return sent;
}

async function run({ env = process.env, fetchFn = fetch } = {}) {
  const keys = { service: env.SUPABASE_SERVICE_ROLE_KEY, resend: env.RESEND_API_KEY };
  if (!keys.service || !keys.resend) return { skipped: "missing keys" };
  // The 30-minute emails go first, then the day-before ones (20 to 26 hours ahead), each side claimed once.
  const due = await rpc("reminders_due", {}, keys.service, fetchFn);
  const tomorrow = await rpc("reminders_due_day_before", {}, keys.service, fetchFn).catch((e) => { console.log("Day-before list failed:", e.message); return []; });
  let sent = 0;
  const pass = async (list, soon) => {
    for (const s of Array.isArray(list) ? list : []) {
      try {
        const subject = soon ? `Your Thinkr session starts at ${timeText(s.session_at)}` : `Tomorrow: your Thinkr session at ${timeText(s.session_at)}`;
        const t = soon ? "tutor" : "tutor_day", f = soon ? "family" : "family_day";
        if (!s.tutor_sent) sent += await remind(s, t, [s.tutor_email], subject, tutorReminder(s, soon), keys, fetchFn);
        if (!s.family_sent) sent += await remind(s, f, [s.family_email, s.student_email], subject, familyReminder(s, soon), keys, fetchFn);
      } catch (e) {
        console.log("Reminder error:", e.message);
      }
    }
  };
  await pass(due, true);
  await pass(tomorrow, false);
  const missing = await rpc("reminders_missing_meet", {}, keys.service, fetchFn).catch((e) => { console.log("Missing Meet list failed:", e.message); return []; });
  let alerts = 0;
  for (const s of Array.isArray(missing) ? missing : []) {
    try {
      if (s.side !== "admin_day" && s.side !== "admin_hour") continue;
      const subject = `No Meet link yet: ${oneLine(s.course, 60)} on ${dayText(s.session_at)} at ${timeText(s.session_at)}`;
      alerts += await remind(s, s.side, [TEAM], subject, teamAlert(s), keys, fetchFn);
    } catch (e) {
      console.log("Missing Meet alert error:", e.message);
    }
  }
  return { due: Array.isArray(due) ? due.length : 0, tomorrow: Array.isArray(tomorrow) ? tomorrow.length : 0, sent, alerts };
}

exports.handler = async () => {
  try {
    const r = await run();
    console.log("Session reminders:", JSON.stringify(r));
    return { statusCode: 200, body: JSON.stringify(r) };
  } catch (e) {
    console.log("Session reminders failed:", e.message);
    return { statusCode: 500, body: "failed" };
  }
};
exports.run = run;
exports.tutorReminder = tutorReminder;
exports.familyReminder = familyReminder;
exports.teamAlert = teamAlert;
