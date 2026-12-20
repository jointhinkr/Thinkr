// Review request emails (Dec 7, 2026, Cami's ask). Runs every hour (netlify.toml).
//
// About an hour after each paid session ends, it emails the person who booked (the parent or guardian
// when the student is under 18 and booked themselves) a link to rate the session: 1 to 5 stars that only
// the Thinkr team sees, and an optional emoji and short thank-you for the tutor. The link opens
// /family/?review#<review code> with no login, and it can only rate. Each session is claimed in the
// database before sending, so the email goes out once and never repeats. The email shows the tutor's
// first name only, never their email or phone.
//
// Needs SUPABASE_SERVICE_ROLE_KEY and RESEND_API_KEY.
const { SUPABASE_URL, render, firstName, oneLine } = require("../lib/offer-mail");

const FROM = "Thinkr <hello@thinkr.social>";
const REPLY_TO = "jointhinkr@gmail.com";
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const LINK_RE = /^https:\/\/thinkr\.social\/family\/\?review#[0-9a-f]{48}$/;
// Dec 9 (Cami): Thinkr's public Google review link, from the Business Profile's "Ask for reviews" share button.
// Left empty, the email simply leaves the Google line out.
const GOOGLE_REVIEW_URL = "https://g.page/r/CRr1alS5YFR2EBI/review";
const GOOGLE_RE = /^https:\/\/(g\.page\/r\/[A-Za-z0-9_-]+(\/review)?|search\.google\.com\/local\/writereview\?placeid=[A-Za-z0-9_-]+)$/;

function dayText(iso) {
  return new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" });
}

function reviewEmail(s) {
  const tutor = firstName(s.tutor_first_name) || "your tutor";
  const student = firstName(s.student_first_name);
  const course = oneLine(s.course, 200);
  const whose = s.to_student ? "your" : student ? `${student}'s` : "your";
  const greet = firstName(s.greet_name);
  const B = require("../lib/brand-mail");
  const hi = s.to_student ? (greet ? `Hi ${greet},` : "Hi,")
    : s.to_guardian ? B.guardianHello(s.guardian_title, s.greet_name)
    : B.familyHello({ parent_name: s.greet_name, parent_title: s.parent_title, booker_role: s.booker_role });
  return render({
    brand: { title: "How did it go?", subtitle: `Your session with ${tutor}, ${dayText(s.session_at)}.` },
    hi,
    lines: [
      `How did ${whose} ${course ? course + " " : ""}session with ${tutor} go on ${dayText(s.session_at)}?`,
      `It takes under a minute. Pick 1 to 5 stars, and if you'd like, send ${tutor} an emoji or a short thank-you.`,
    ],
    after: [`Only the Thinkr team sees your stars. ${tutor} sees the emoji and thank-you, and a thank-you can show on their profile with the class name only, never your name.`],
    button: { label: "Rate the session", url: s.review_link },
    links: GOOGLE_RE.test(GOOGLE_REVIEW_URL) ? [{ before: "If you have one more minute, a Google review helps other families find Thinkr:", label: "Review Thinkr on Google", url: GOOGLE_REVIEW_URL }] : [],
  });
}

// Dec 15 (Cami: "after a session is over can a thing be sent to the thinkr chat"): the same nudge also goes
// in the family's Thinkr chat, from the Thinkr team. kind 'review' makes the family's chat show the buttons.
function chatNudge(s) {
  const tutor = firstName(s.tutor_first_name);
  return `Hope your session${tutor ? " with " + tutor : ""} was a great one! 🌟 Could you help us out with a quick review? It takes under a minute and helps more students find Thinkr. Thank you!`;
}
async function postNudge(s, key, fetchFn) {
  try {
    const res = await fetchFn(`${SUPABASE_URL}/rest/v1/thinkr_chat`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ request_id: s.request_id, sender: "admin", kind: "review", body: chatNudge(s), ai_checked_at: new Date().toISOString() }),
    });
    if (!res.ok) console.log("Review chat note not posted. Status:", res.status);
    return res.ok;
  } catch (e) { console.log("Review chat note not posted:", e.message); return false; }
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
  if (!res.ok) console.log("Review email not sent. Resend status:", res.status);
  return res.ok;
}

async function run({ env = process.env, fetchFn = fetch } = {}) {
  const keys = { service: env.SUPABASE_SERVICE_ROLE_KEY, resend: env.RESEND_API_KEY };
  if (!keys.service || !keys.resend) return { skipped: "missing keys" };
  const due = await rpc("review_emails_due", {}, keys.service, fetchFn);
  let sent = 0, posted = 0;
  for (const s of Array.isArray(due) ? due : []) {
    try {
      const to = String(s.to_email || "").trim().toLowerCase();
      if (!EMAIL_RE.test(to) || !LINK_RE.test(String(s.review_link || ""))) continue;
      const claimed = await rpc("review_email_claim", { p_request: s.request_id, p_session_no: s.session_no }, keys.service, fetchFn);
      if (claimed !== true) continue;
      const tutor = firstName(s.tutor_first_name);
      const ok = await sendMail(keys.resend, to, tutor ? `How was your session with ${tutor}?` : "How was your Thinkr session?", reviewEmail(s), fetchFn);
      if (ok) { sent++; if (await postNudge(s, keys.service, fetchFn)) posted++; }
      else await rpc("review_email_unclaim", { p_request: s.request_id, p_session_no: s.session_no }, keys.service, fetchFn).catch(() => {});
    } catch (e) {
      console.log("Review email error:", e.message);
    }
  }
  return { due: Array.isArray(due) ? due.length : 0, sent, posted };
}

exports.handler = async () => {
  try {
    const r = await run();
    console.log("Review emails:", JSON.stringify(r));
    return { statusCode: 200, body: JSON.stringify(r) };
  } catch (e) {
    console.log("Review emails failed:", e.message);
    return { statusCode: 500, body: "failed" };
  }
};
exports.run = run;
exports._chatNudge = chatNudge;
exports.reviewEmail = reviewEmail;
