// Emails for the "Needs you" flow (Dec 4, 2026). Cami picks a tutor and a time in Admin, the tutor
// approves on their session board, Cami sends it to the family, the family approves on their family
// page, and the pay link goes out right away. These emails show first names, the class and the time
// only: a tutor never gets a family's name, email or phone, and a family never gets a tutor's.
const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFubmpqdnh4cGZreHF6em53bGN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEwNDU1NzMsImV4cCI6MjA5NjYyMTU3M30.UZ_K_WFRf5ceplC1k6CqDJiY2zFpxVwKMbi9G2cTDAM";
const FROM = "Thinkr <hello@thinkr.social>";
const TEAM = "jointhinkr@gmail.com";
const BOARD = "https://thinkr.social/portal/?for=tutor#board";
const ADMIN = "https://thinkr.social/portal/?for=admin#admin";
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

const esc = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const firstName = (n) => String(n || "").trim().split(/\s+/)[0].replace(/[<>&"\r\n]/g, "").slice(0, 40);
const oneLine = (v, max) => String(v == null ? "" : v).replace(/[\r\n]+/g, " ").trim().slice(0, max);
function headers(jwt) { return { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" }; }
async function sbGet(path, jwt) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: headers(jwt) });
  if (!res.ok) throw new Error("Supabase " + res.status);
  return res.json();
}
async function rpc(name, body, jwt) {
  return fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, { method: "POST", headers: headers(jwt), body: JSON.stringify(body || {}) });
}
function whenText(iso) {
  const d = new Date(iso), tz = { timeZone: "America/New_York" };
  return d.toLocaleDateString("en-US", { ...tz, weekday: "long", month: "long", day: "numeric" }) + " at " +
    d.toLocaleTimeString("en-US", { ...tz, hour: "numeric", minute: "2-digit" }) + " Eastern time";
}
function lengthText(r) {
  if (r.price_key === "hw" || r.session_minutes === 30) return "30 minutes, homework help";
  const h = r.hours_requested || 1;
  return h === 1 ? "1 hour" : `${h} hours`;
}
const course = (r) => [r.course, r.second_course].filter(Boolean).join(" and ").replace(/[\r\n]+/g, " ").slice(0, 200);

// One email: lines of text, rows of details, one button.
// brand: { title, subtitle } puts it in the Thinkr layout (Dec 16, 2026: every email to families and customers).
function render({ hi, lines, rows = [], after = [], button, links = [], brand }) {
  const text = [...(brand && brand.title ? [brand.title, ...(brand.subtitle ? [brand.subtitle] : []), ""] : []), hi, "", ...lines.flatMap((l) => [l, ""]), ...rows.map(([k, v]) => `${k}: ${v}`), ...(rows.length ? [""] : []),
    ...after.flatMap((l) => [l, ""]), button ? `${button.label}: ${button.url}` : "", "", ...links.flatMap((k) => [`${k.before} ${k.label}: ${k.url}`, ""]), "Thank you,", "The Thinkr team", "https://thinkr.social"].join("\n");
  if (brand) {
    const B = require("./brand-mail");
    const inner = B.p(esc(hi)) + lines.map((l) => B.p(esc(l))).join("") + B.box(brand.box || "", rows) +
      after.map((l) => B.p(esc(l))).join("") + (button ? B.button(button.label, button.url) : "") +
      links.map((k) => B.p(`${esc(k.before)} <a href="${esc(k.url)}" style="color:${B.BLUE}">${esc(k.label)}</a>`)).join("") + B.signoff();
    return { text, html: B.frame({ title: brand.title, subtitle: brand.subtitle, inner }) };
  }
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<p>${esc(hi)}</p>
${lines.map((l) => `<p>${esc(l)}</p>`).join("\n")}
${rows.length ? `<p>${rows.map(([k, v]) => `<strong>${esc(k)}:</strong> ${esc(v)}`).join("<br>")}</p>` : ""}
${after.map((l) => `<p>${esc(l)}</p>`).join("\n")}
${button ? `<p><a href="${button.url}" style="display:inline-block;background:#2B3FD6;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">${esc(button.label)}</a></p>` : ""}
${links.map((k) => `<p>${esc(k.before)} <a href="${k.url}" style="color:#2B3FD6">${esc(k.label)}</a></p>`).join("\n")}
<p>Thank you,<br>The Thinkr team<br><a href="https://thinkr.social">thinkr.social</a></p>
</div>`;
  return { text, html };
}

async function send(key, to, subject, body, replyTo = TEAM) {
  if (!EMAIL_RE.test(String(to || "").trim())) return { ok: false, error: "no email" };
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [String(to).trim()], reply_to: replyTo, subject: oneLine(subject, 120), text: body.text, html: body.html }),
  });
  if (!res.ok) console.log("Offer email not sent. Resend status:", res.status);
  return { ok: res.ok };
}

// To the tutor Cami picked: approve it on the board.
function tutorOfferEmail(tutorFirst, r) {
  return render({
    hi: tutorFirst ? `Hi ${tutorFirst},` : "Hi,",
    lines: ["Thinkr would like you to tutor a new student. Only you can see this request."],
    rows: [["Class", course(r)], ["Grade", r.student_grade], ["Length", lengthText(r)], ["First session", whenText(r.suggested_start)],
      ["Language", r.language && r.language !== "English" ? r.language : ""], ["Times that work for them", oneLine(r.availability, 200)]].filter((x) => x[1]),
    after: ["If that time works, open your session board and press Approve. Thinkr makes the Google Meet link for you. If it doesn't, press Can't take it and we'll find someone else. The family sees your first name only, and they pay before the session."],
    button: { label: "Approve on your session board", url: BOARD },
  });
}

// To the family, once the tutor approved: approve on the family page.
function familyOfferEmail(v) {
  const who = v.student ? `${v.student}'s` : "your";
  return render({
    brand: { title: "We found your tutor!", subtitle: `${v.tutor} can teach ${v.course}.`, box: "Your session" },
    hi: v.hello || (v.parent ? `Hi ${v.parent},` : "Hi,"),
    lines: [v.asked ? `${v.asked} isn't free for ${who} ${v.course} booking, so we found another tutor who can do it.` : `We found a tutor for ${who} ${v.course} booking.`],
    rows: [["Tutor", v.tutor + (v.level ? `, ${v.level.toLowerCase()} tutor` : "")], ["First session", v.when], ["Length", v.length]],
    after: [v.oneLine ? `About ${v.tutor}: ${v.oneLine}` : "", "Nothing is booked until you approve. Open your family page to approve or say no. Once you approve, we'll email you the payment link right away. If you say no, we'll find someone else."].filter(Boolean),
    button: { label: "Approve or say no", url: v.link },
  });
}

// To the family, when a tutor can't make the exact time they booked and offers another (Dec 14, 2026).
function familyNewTimeEmail(v) {
  const who = v.student ? `${v.student}'s` : "your";
  return render({
    brand: { title: "A new time for you", subtitle: `${v.tutor} offered another time.`, box: "The new time" },
    hi: v.hello || (v.parent ? `Hi ${v.parent},` : "Hi,"),
    lines: [`${v.tutor} would like to tutor ${who} ${v.course} session, but can't make ${v.oldWhen}. They offered another time instead.`],
    rows: [["Tutor", v.tutor], ["New time", v.when], ["Length", v.length]],
    after: ["Nothing changes until you approve. Open your family page to approve the new time or say no. If you say no, your booking stays at the time you picked and another tutor can claim it."],
    button: { label: "Approve or say no", url: v.link },
  });
}

// To the tutor, once the family approved.
function tutorConfirmedEmail(tutorFirst, r, assigned) {
  return render({
    hi: tutorFirst ? `Hi ${tutorFirst},` : "Hi,",
    lines: [assigned ? `Thinkr put you on ${course(r)}. The session is on your board now.` : `The family approved you for ${course(r)}. The session is on your board now.`],
    rows: [["First session", whenText(r.session_start)], ["Length", lengthText(r)]],
    after: ["They pay before the session. Thinkr makes the Google Meet link and adds it to your board, and the family sees it once they have paid."],
    button: { label: "Open your session board", url: BOARD },
  });
}

// To Thinkr, when a tutor or a family answers.
function teamEmail(line) {
  return render({ hi: "Hi Thinkr team,", lines: [line], button: { label: "Open Needs you in Admin", url: ADMIN } });
}

module.exports = { SUPABASE_URL, SUPABASE_ANON_KEY, TEAM, sbGet, rpc, send, whenText, lengthText, course, firstName, oneLine,
  tutorOfferEmail, familyOfferEmail, familyNewTimeEmail, tutorConfirmedEmail, teamEmail, render };
