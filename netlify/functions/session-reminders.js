// Session reminder emails (Dec 5, 2026, Cami's ask). Runs every 5 minutes (netlify.toml).
//
// For every paid session it emails the tutor and the student or family twice (Dec 16, Cami: "Just 8 AM and
// 15 min", "if the session is before 12 pm noon then send it 8pm the night before", "change the 8 ton 6pm
// and 6am"): at 6 AM Eastern on the day for a session at noon or later, or at 6 PM Eastern the night before
// for a session before noon, and again about 15 minutes before, with the time in Eastern time and the
// Google Meet link. The old day-before email is off (KEEP_DAY_BEFORE). Each side
// is claimed in the database before sending, so a reminder goes out only once. The two sides get
// separate emails: the tutor sees the student's first name only, and the family sees the tutor's first
// name only. Nobody's email or phone is shown to the other side.
//
// Needs SUPABASE_SERVICE_ROLE_KEY and RESEND_API_KEY.
const { SUPABASE_URL, render, firstName, oneLine } = require("../lib/offer-mail");
const { runAutoMeet } = require("../lib/auto-meet");
const { guardianEmails } = require("../lib/guardian-copy");
const { familyHello } = require("../lib/brand-mail");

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
const KEEP_DAY_BEFORE = false;
const goodLink = (l) => (MEET_RE.test(String(l || "").trim()) ? String(l).trim() : "");

// mode: "soon" (about 15 minutes before), "morning" (6 AM the same day, or 6 PM the night before a
// session before noon, when s.evening is true) or "day" (the old day-before email, Dec 12, after Anna's session:
// "we can never have that Google meet fiasco happen again"). true/false still mean soon/day.
const modeOf = (m) => (m === true || m === undefined ? "soon" : m === false ? "day" : m);
const whenWord = (s, mode) => (mode === "soon" ? "soon" : mode === "morning" && !s.evening ? "today" : "tomorrow");
const startLine = (s, who, m) => {
  const mode = modeOf(m), w = who ? ` with ${who}` : "";
  if (mode === "soon") return `Your Thinkr session${w} starts in about 15 minutes, at ${timeText(s.session_at)}.`;
  if (whenWord(s, mode) === "today") return `Your Thinkr session${w} is today at ${timeText(s.session_at)}. Here's the Google Meet link so it's ready.`;
  return `Your Thinkr session${w} is tomorrow, ${dayText(s.session_at)}, at ${timeText(s.session_at)}. Here's the Google Meet link so it's ready.`;
};

function tutorReminder(s, m = true) {
  const link = goodLink(s.meet_link);
  const student = firstName(s.student_first_name);
  const mode = modeOf(m), word = whenWord(s, mode);
  return render({
    brand: mode === "soon"
      ? { title: "Almost time!", subtitle: `Your session starts at ${timeText(s.session_at)}.`, box: "Your session" }
      : { title: `You're teaching ${word}`, subtitle: word === "today" ? `Starts at ${timeText(s.session_at)}.` : `${dayText(s.session_at)} at ${timeText(s.session_at)}.`, box: "Your session" },
    hi: s.tutor_first_name ? `Hi ${firstName(s.tutor_first_name)},` : "Hi,",
    lines: [startLine(s, student, m)],
    rows: [["Class", oneLine(s.course, 200)], ["When", `${dayText(s.session_at)} at ${timeText(s.session_at)}`], ["Google Meet", link || "on your session board"]],
    after: [link ? "Join a couple of minutes early so you're ready when your student arrives." : "The Meet link isn't set yet. Open your session board, and reply to this email if it's still missing.",
      "Record every session. Once you're in Meet, check for the red recording dot at the top. If it isn't there, start it yourself: on a computer, click Activities (or Meeting tools) at the bottom right, then Recording, then Start recording. If you can't find it, call or text Thinkr at (786) 828-4283 before you start teaching."],
    button: link ? { label: "Join Google Meet", url: link } : { label: "Open your session board", url: BOARD },
  });
}

function familyReminder(s, m = true) {
  const mode = modeOf(m), soon = mode === "soon", word = whenWord(s, mode);
  const link = goodLink(s.meet_link);
  const tutor = firstName(s.tutor_first_name);
  return render({
    brand: { title: soon ? "See you soon!" : `Your session is ${word}`, subtitle: soon || word === "today" ? `Starts at ${timeText(s.session_at)}.` : `${dayText(s.session_at)} at ${timeText(s.session_at)}.`, box: "Your session" },
    hi: familyHello(s),
    lines: [startLine(s, tutor, mode)],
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
    after: ["Add the Meet link in Admin. The family and tutor emails send the link automatically once it's saved, as long as it's in before the 15-minute reminder."],
    button: { label: "Open Admin", url: ADMIN },
  });
}

// Dec 13 (Cami: "Build both"): families pay after a tutor claims. An unpaid first session gets a reminder
// halfway to its pay-by time, and at the pay-by time it goes back to other tutors (the second time, the booking closes).
const money = (c) => "$" + (Math.round(Number(c) || 0) / 100).toFixed(Number(c) % 100 ? 2 : 0);
const atText = (iso) => `${dayText(iso)} at ${timeText(iso)}`;

function payReminder(s) {
  const tutor = firstName(s.tutor_first_name);
  return render({
    brand: { title: "Your tutor said yes!", subtitle: `Please pay by ${atText(s.pay_by)} to keep this time.`, box: "To keep your time" },
    hi: familyHello(s),
    lines: [`${tutor || "A Thinkr tutor"} accepted your ${oneLine(s.course, 120)} session on ${atText(s.session_at)}. Please pay by ${atText(s.pay_by)} to keep this time.`],
    rows: [["Price", money(s.price_cents)], ["Pay by", atText(s.pay_by)]],
    after: ["If it isn't paid by then, we give the time back to the tutor, and nothing is charged. Your Google Meet link shows on your family page once it's paid."],
    button: { label: "Pay on your family page", url: s.family_link },
  });
}

function releasedFamily(s, closed) {
  return render({
    brand: { title: "This time was released", subtitle: "Nothing was charged." },
    hi: familyHello(s),
    lines: [`Your ${oneLine(s.course, 120)} session on ${atText(s.session_at)} wasn't paid by ${timeText(s.pay_by)}, so we gave the time back to the tutor. Nothing was charged.`],
    after: [closed ? "We've closed this booking. You're welcome to book again any time at thinkr.social." : "Your request is still open, and we'll email you as soon as another tutor accepts it."],
    button: closed ? { label: "Book again", url: "https://thinkr.social/#book" } : { label: "Open your family page", url: s.family_link },
  });
}

function releasedTutor(s) {
  return render({
    brand: { title: "This time was released", subtitle: "It's off your schedule." },
    hi: s.tutor_first_name ? `Hi ${firstName(s.tutor_first_name)},` : "Hi,",
    lines: [`The ${oneLine(s.course, 120)} session on ${atText(s.session_at)} wasn't paid in time, so it's off your schedule. You don't need to do anything.`],
    after: ["Thank you for picking it up. New requests show on your session board."],
    button: { label: "Open your session board", url: BOARD },
  });
}

function teamNote(lines) {
  return render({ hi: "Hi,", lines, button: { label: "Open Admin", url: ADMIN } });
}

async function payPass(keys, fetchFn) {
  let sent = 0;
  const due = await rpc("pay_due", {}, keys.service, fetchFn).catch((e) => { console.log("Pay list failed:", e.message); return []; });
  const g = await guardianEmails((Array.isArray(due) ? due : []).map((s) => s.request_id), keys.service, fetchFn);
  for (const s of Array.isArray(due) ? due : []) {
    try {
      const fam = [s.family_email, s.student_email, g.get(String(s.request_id))];
      if (s.stage === "pay_remind") {
        s.session_no = s.round;
        sent += await remind(s, "pay_remind", fam, `Please pay by ${timeText(s.pay_by)} to keep your Thinkr session`, payReminder(s), keys, fetchFn);
      } else if (s.stage === "pay_release") {
        const claimed = await rpc("reminder_claim", { p_request: s.request_id, p_session_no: s.round, p_side: "pay_release" }, keys.service, fetchFn);
        if (claimed !== true) continue;
        const out = await rpc("pay_release", { p_request: s.request_id, p_round: s.round }, keys.service, fetchFn).catch(() => null);
        if (out !== "open" && out !== "closed") {
          await rpc("reminder_unclaim", { p_request: s.request_id, p_session_no: s.round, p_side: "pay_release" }, keys.service, fetchFn).catch(() => {});
          continue;
        }
        const closed = out === "closed";
        const to = [...new Set(fam.map((a) => String(a || "").trim().toLowerCase()).filter((a) => EMAIL_RE.test(a)))];
        for (const a of to) if (await sendMail(keys.resend, a, "Your Thinkr session time was released", releasedFamily(s, closed), fetchFn)) sent++;
        if (EMAIL_RE.test(String(s.tutor_email || "").trim())) {
          if (await sendMail(keys.resend, String(s.tutor_email).trim(), `Not paid in time: ${oneLine(s.course, 60)} on ${dayText(s.session_at)}`, releasedTutor(s), fetchFn)) sent++;
        }
        if (await sendMail(keys.resend, TEAM, `Released, not paid: ${oneLine(s.course, 60)} on ${dayText(s.session_at)}`,
          teamNote([`The ${oneLine(s.course, 120)} session on ${atText(s.session_at)} with ${firstName(s.tutor_first_name) || "a tutor"} wasn't paid by ${atText(s.pay_by)}. ${closed ? "It was the second time, so the booking is closed." : "It's back on the session board for other tutors."}`]), fetchFn)) sent++;
      }
    } catch (e) {
      console.log("Pay reminder error:", e.message);
    }
  }
  const issues = await rpc("admin_pay_issues", {}, keys.service, fetchFn).catch((e) => { console.log("Pay issues failed:", e.message); return []; });
  for (const s of Array.isArray(issues) ? issues : []) {
    try {
      const student = firstName(s.student_first_name);
      if (s.side === "admin_unclaimed") {
        sent += await remind(s, s.side, [TEAM], `No tutor yet: ${oneLine(s.course, 60)}`,
          teamNote([`No tutor has claimed the ${oneLine(s.course, 120)} request${student ? ` for ${student}` : ""} in a day. Nothing has been charged.`, "You can send it to a tutor yourself from Admin."]), keys, fetchFn);
      } else if (s.side === "admin_short" && Number(s.short_cents) > 0) {
        sent += await remind(s, s.side, [TEAM], `Paid ${money(s.short_cents)} short: ${oneLine(s.course, 60)}`,
          teamNote([`The family paid ${money(s.short_cents)} less than ${firstName(s.tutor_first_name) ? firstName(s.tutor_first_name) + "'s" : "the tutor's"} rate for ${oneLine(s.course, 120)}${student ? ` (${student})` : ""}. Their family page shows the difference.`]), keys, fetchFn);
      }
    } catch (e) {
      console.log("Pay issue alert error:", e.message);
    }
  }
  return sent;
}

// Dec 13 (Ben's ask, Cami: "Build both"): after each paid session, one email to the tutor who taught it,
// with a button that opens that session's Add recording form on the portal's Recordings tab.
const RECORDINGS = "https://thinkr.social/portal/?for=tutor#recordings";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function recordingAsk(s) {
  const tutor = firstName(s.tutor_first_name), student = firstName(s.student_first_name);
  const id = UUID_RE.test(String(s.payment_id || "")) ? String(s.payment_id) : "";
  return render({
    brand: { title: "Thanks for teaching!", subtitle: "One last step: add the recording.", box: "The session" },
    hi: tutor ? `Hi ${tutor},` : "Hi,",
    lines: [`Thanks for teaching ${student || "your student"} today. Please add the session's Google Meet recording so it counts as complete and your pay goes out.`],
    rows: [["Class", oneLine(s.course, 200)], ["When", atText(s.session_at)]],
    after: ["The easiest way: when Google emails you that the recording is ready, copy the link to the recording and paste it in. Make sure it's shared with jointhinkr@gmail.com. You can upload the file instead if you have it."],
    button: { label: "Add the recording", url: id ? `${RECORDINGS}/${id}` : RECORDINGS },
  });
}

// Dec 14 (Cami): a tutor's chat message, sent as an email too when they tick "Also email it". Thinkr sends it
// to the student and family, so the tutor never sees their addresses. Replies go through the family page.
function chatEmail(m) {
  const tutor = firstName(m.tutor_first_name) || "Your tutor", student = firstName(m.student_first_name);
  const text = String(m.body || "").slice(0, 2000);
  return render({
    brand: { title: "A message from your tutor", subtitle: `${tutor} wrote to you in Thinkr chat.` },
    hi: student ? `Hi ${student},` : "Hi,",
    lines: [`${tutor}, your Thinkr tutor, sent you a message in Thinkr chat:`, ...text.split(/\n+/).map((l) => l.trim()).filter(Boolean).slice(0, 30).map((l) => `"${l}"`)],
    after: [m.file_name && m.file_name !== m.body ? `They also sent a file (${oneLine(m.file_name, 120)}). Open it on your family page.` : "",
      "To reply, open your family page and write back in Thinkr chat. Replies to this email go to the Thinkr team, not your tutor."].filter(Boolean),
    button: { label: "Open Thinkr chat", url: m.family_link },
  });
}

// Dec 14 (Cami, "Both"): once Thinkr emails a tutor's chat message, a short "sent" notice goes to the tutor and
// to the Thinkr team. The tutor's notice names the student only, never the family's address.
function chatSentNotice(m, forTeam, count, at) {
  const tutor = firstName(m.tutor_first_name) || "The tutor", student = firstName(m.student_first_name) || "the student";
  const first = String(m.body || "").split(/\n+/).map((l) => l.trim()).filter(Boolean)[0] || "";
  return render({
    hi: forTeam ? "Hi," : (m.tutor_first_name ? `Hi ${firstName(m.tutor_first_name)},` : "Hi,"),
    lines: [forTeam
      ? `${tutor}'s chat message to ${student} was emailed to the family (${count} ${count === 1 ? "address" : "addresses"}) at ${timeText(at)}.`
      : `Your Thinkr chat message to ${student} was emailed to ${student}'s family at ${timeText(at)}.`,
      first ? `"${oneLine(first, 200)}"` : ""].filter(Boolean),
    after: forTeam ? [] : ["You'll also see \"Emailed\" under the message in your portal chat. Replies come back in Thinkr chat."],
    button: forTeam ? { label: "Open Admin", url: ADMIN } : { label: "Open your chats", url: "https://thinkr.social/portal/?for=tutor#messages" },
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
  // Automatic Meet links first (off until the Google setup is in Netlify), so reminders carry the new link.
  const meets = await runAutoMeet(env, (n, b) => rpc(n, b, keys.service, fetchFn), fetchFn)
    .catch((e) => { console.log("Auto Meet failed:", e.message); return { failed: true }; });
  // The 15-minute emails go first, then the first ones (6 AM that day or 6 PM the night before), each side claimed once.
  const due = await rpc("reminders_due", {}, keys.service, fetchFn);
  const morning = await rpc("reminders_due_morning", {}, keys.service, fetchFn).catch((e) => { console.log("Morning list failed:", e.message); return []; });
  const tomorrow = KEEP_DAY_BEFORE
    ? await rpc("reminders_due_day_before", {}, keys.service, fetchFn).catch((e) => { console.log("Day-before list failed:", e.message); return []; })
    : [];
  let sent = 0;
  const all = [due, morning, tomorrow].flatMap((l) => (Array.isArray(l) ? l : []));
  const g = await guardianEmails(all.map((s) => s.request_id), keys.service, fetchFn);
  const SIDES = { soon: ["tutor", "family"], morning: ["tutor_morn", "family_morn"], day: ["tutor_day", "family_day"] };
  const pass = async (list, mode) => {
    for (const s of Array.isArray(list) ? list : []) {
      try {
        const word = whenWord(s, mode);
        const subject = mode === "soon" ? `Your Thinkr session starts at ${timeText(s.session_at)}`
          : `${word === "today" ? "Today" : "Tomorrow"}: your Thinkr session at ${timeText(s.session_at)}`;
        const [t, f] = SIDES[mode];
        if (!s.tutor_sent) sent += await remind(s, t, [s.tutor_email], subject, tutorReminder(s, mode), keys, fetchFn);
        if (!s.family_sent) sent += await remind(s, f, [s.family_email, s.student_email, g.get(String(s.request_id))], subject, familyReminder(s, mode), keys, fetchFn);
      } catch (e) {
        console.log("Reminder error:", e.message);
      }
    }
  };
  await pass(due, "soon");
  await pass(morning, "morning");
  await pass(tomorrow, "day");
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
  const pay = await payPass(keys, fetchFn);
  const recs = await rpc("rec_ask_due", {}, keys.service, fetchFn).catch((e) => { console.log("Recording list failed:", e.message); return []; });
  let recAsks = 0;
  for (const s of Array.isArray(recs) ? recs : []) {
    try {
      if (s.side !== "rec_ask") continue;
      recAsks += await remind(s, "rec_ask", [s.tutor_email], `Add the recording: ${oneLine(s.course, 60)} on ${dayText(s.session_at)}`, recordingAsk(s), keys, fetchFn);
    } catch (e) {
      console.log("Recording email error:", e.message);
    }
  }
  const chats = await rpc("chat_email_due2", {}, keys.service, fetchFn).catch((e) => { console.log("Chat email list failed:", e.message); return []; });
  let chatEmails = 0;
  const gc = await guardianEmails((Array.isArray(chats) ? chats : []).map((m) => m.request_id), keys.service, fetchFn);
  for (const m of Array.isArray(chats) ? chats : []) {
    try {
      if (!/^https:\/\/thinkr\.social\/family\/#[A-Za-z0-9_-]+$/.test(String(m.family_link || ""))) continue;
      const to = [...new Set([m.family_email, m.student_email, gc.get(String(m.request_id))].map((a) => String(a || "").trim().toLowerCase()).filter((a) => EMAIL_RE.test(a)))];
      if (!to.length) continue;
      if ((await rpc("chat_email_mark", { p_id: m.id }, keys.service, fetchFn)) !== true) continue;
      const subject = `New message from ${firstName(m.tutor_first_name) || "your tutor"} on Thinkr`;
      let out = 0;
      for (const a of to) if (await sendMail(keys.resend, a, subject, chatEmail(m), fetchFn)) out++;
      chatEmails += out;
      if (out) {
        const at = new Date().toISOString(), student = firstName(m.student_first_name) || "your student";
        const tutorTo = String(m.tutor_email || "").trim().toLowerCase();
        if (EMAIL_RE.test(tutorTo)) await sendMail(keys.resend, tutorTo, `Sent: your message to ${student} was emailed`, chatSentNotice(m, false, out, at), fetchFn);
        await sendMail(keys.resend, TEAM, `Sent: ${firstName(m.tutor_first_name) || "A tutor"}'s chat message to ${firstName(m.student_first_name) || "a student"} was emailed`, chatSentNotice(m, true, out, at), fetchFn);
      }
    } catch (e) {
      console.log("Chat email error:", e.message);
    }
  }
  return { due: Array.isArray(due) ? due.length : 0, morning: Array.isArray(morning) ? morning.length : 0, tomorrow: tomorrow.length, sent, alerts, pay, recAsks, chatEmails, meets };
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
exports.payReminder = payReminder;
exports.recordingAsk = recordingAsk;
exports.chatEmail = chatEmail;
