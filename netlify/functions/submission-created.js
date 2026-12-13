// Runs automatically after a verified Netlify Forms submission.
// Sends a thank-you email to tutor applicants through Resend, and for
// applicants under 18, a separate note to the parent or guardian they listed.
// Needs RESEND_API_KEY in Netlify's environment variables. If the key is
// missing or the send fails, it logs a short note and does nothing else.

const FROM = "Thinkr <hello@thinkr.social>";
const REPLY_TO = "jointhinkr@gmail.com";
const SUBJECT = "Thank you for applying to Thinkr";

function firstName(name) {
  const n = String(name || "").trim().split(/\s+/)[0] || "";
  return n.replace(/[<>&"]/g, "").slice(0, 40);
}

function textBody(first) {
  return [
    first ? `Hi ${first},` : "Hi,",
    "",
    "Thank you for applying to tutor with Thinkr. We received your application and we read every one.",
    "",
    "What happens next:",
    "- Within 1 to 3 business days, we review your classes and grades.",
    "- Many tutors don't need an interview. If we'd like a quick 5 to 10 minute video call, we'll email you a link to pick a time.",
    "- Once you're approved, you get an email with your Thinkr login. Set your password, check your profile, and you can start taking students.",
    "",
    "If you have not heard from us in 3 business days, email us at jointhinkr@gmail.com.",
    "",
    "If you have a question or concern in the meantime, just reply to this email or write to jointhinkr@gmail.com. You can also follow us on Instagram at @jointhinkr (https://www.instagram.com/jointhinkr/).",
    "",
    "Thank you,",
    "The Thinkr team",
    "https://thinkr.social",
  ].join("\n");
}

function htmlBody(first) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<p>${first ? `Hi ${first},` : "Hi,"}</p>
<p>Thank you for applying to tutor with Thinkr. We received your application and we read every one.</p>
<p><strong>What happens next</strong></p>
<ul>
<li>Within 1 to 3 business days, we review your classes and grades.</li>
<li>Many tutors don't need an interview. If we'd like a quick 5 to 10 minute video call, we'll email you a link to pick a time.</li>
<li>Once you're approved, you get an email with your Thinkr login. Set your password, check your profile, and you can start taking students.</li>
</ul>
<p>If you have not heard from us in 3 business days, email us at <a href="mailto:jointhinkr@gmail.com">jointhinkr@gmail.com</a>.</p>
<p>If you have a question or concern in the meantime, just reply to this email or write to <a href="mailto:jointhinkr@gmail.com">jointhinkr@gmail.com</a>. You can also follow us on Instagram at <a href="https://www.instagram.com/jointhinkr/">@jointhinkr</a>.</p>
<p>Thank you,<br>The Thinkr team<br><a href="https://thinkr.social">thinkr.social</a></p>
</div>`;
}

function esc(v) {
  return String(v || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

function clip(v, n) {
  return String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
}

// Same rule as the application form: 10 to 15 digits, so a number with an area code.
function phoneOk(v) {
  const n = String(v || "").replace(/\D/g, "").length;
  return n >= 10 && n <= 15;
}

const ABOUT =
  "Thinkr is an online tutoring network where high school and college students tutor other students in courses they recently took and did well in. " +
  "Sessions take place on Google Meet and are recorded, and tutors are paid for every session they teach. " +
  "Before Thinkr approves a tutor, we check their grades, check their birthday against their legal government ID and search the public sex offender registry, and most tutors also have a 5 to 10 minute video interview.";

function summaryRows(data) {
  return [
    ["Name", clip(data.name, 80)],
    ["School", clip(data.school, 120)],
    ["Grade or year", clip(data.grade_year, 80)],
    ["Courses offered", clip(String(data.courses || "").replace(/\s*\n\s*/g, "; "), 400)],
    ["Languages", clip(data.languages, 120)],
    ["Hours per week", clip(data.hours, 40)],
  ].filter((r) => r[1]);
}

function consentLink(data) {
  return "https://thinkr.social/parent-consent?applicant=" + encodeURIComponent(clip(data.name, 80));
}

function guardianText(gFirst, child, data) {
  const c = child || "The applicant";
  const c2 = child || "the applicant";
  return [
    gFirst ? `Hi ${gFirst},` : "Hi,",
    "",
    `${c} applied to tutor with Thinkr and listed you as their parent or guardian. Because ${c2} is under 18, we want you to know what Thinkr is and what happens next.`,
    "",
    "What Thinkr is",
    ABOUT + " You can learn more at https://thinkr.social.",
    "",
    `What ${c2} sent us`,
    ...summaryRows(data).map((r) => `${r[0]}: ${r[1]}`),
    "",
    "What happens next",
    "- We review the application within 1 to 3 business days.",
    "- We may also hold a short 5 to 10 minute video interview with your teen on Google Meet.",
    `- Please fill out this short parent consent form. Nothing moves forward for ${c2} without it: ${consentLink(data)}`,
    `- If ${c2} is accepted, you sign the tutor agreement together.`,
    "",
    "If you have any questions, or you did not expect this email, reply to this email or write to us at jointhinkr@gmail.com.",
    "",
    "Thank you,",
    "The Thinkr team",
    "https://thinkr.social",
  ].join("\n");
}

function guardianHtml(gFirst, child, data) {
  const c = esc(child || "The applicant");
  const c2 = esc(child || "the applicant");
  const rows = summaryRows(data)
    .map((r) => `<tr><td style="padding:4px 16px 4px 0;color:#555866;vertical-align:top;white-space:nowrap">${r[0]}</td><td style="padding:4px 0">${esc(r[1])}</td></tr>`)
    .join("");
  const h = 'style="font-size:16px;margin:24px 0 8px"';
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<p>${gFirst ? `Hi ${esc(gFirst)},` : "Hi,"}</p>
<p>${c} applied to tutor with Thinkr and listed you as their parent or guardian. Because ${c2} is under 18, we want you to know what Thinkr is and what happens next.</p>
<h2 ${h}>What Thinkr is</h2>
<p>${ABOUT} You can learn more at <a href="https://thinkr.social">thinkr.social</a>.</p>
<h2 ${h}>What ${c2} sent us</h2>
<table style="border-collapse:collapse;font-size:15px">${rows}</table>
<h2 ${h}>What happens next</h2>
<ul>
<li>We review the application within 1 to 3 business days.</li>
<li>We may also hold a short 5 to 10 minute video interview with your teen on Google Meet.</li>
<li>Please fill out this <a href="${esc(consentLink(data))}">short parent consent form</a>. Nothing moves forward for ${c2} without it.</li>
<li>If ${c2} is accepted, you sign the tutor agreement together.</li>
</ul>
<p>If you have any questions, or you did not expect this email, reply to this email or write to us at <a href="mailto:jointhinkr@gmail.com">jointhinkr@gmail.com</a>.</p>
<p>Thank you,<br>The Thinkr team<br><a href="https://thinkr.social">thinkr.social</a></p>
</div>`;
}

const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

async function send(key, to, subject, text, html, label) {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject, text, html }),
    });
    if (!res.ok) console.log(`${label} email not sent. Resend status:`, res.status);
  } catch (err) {
    console.log(`${label} email not sent:`, err && err.message);
  }
}

// Family booking requests also go on the tutor portal's session board.
// The board shows tutors the course, grade and times only. Contact details stay
// private until Thinkr confirms a match. Uses the public (anon) key, which can only
// call portal_submit_request; it cannot read anything back.
const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFubmpqdnh4cGZreHF6em53bGN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEwNDU1NzMsImV4cCI6MjA5NjYyMTU3M30.UZ_K_WFRf5ceplC1k6CqDJiY2zFpxVwKMbi9G2cTDAM";
const BOARD_FIELDS = ["request_type", "tutor_type", "student_grade", "course", "curriculum", "needs", "language",
  "availability", "preferred_time", "last_minute", "hours", "second_course", "parent_name", "email", "student_first_name", "call_with", "phone", "wanted_at", "test_date",
  "booker_role", "student_age", "student_email", "guardian_name", "guardian_email", "guardian_phone"];

// Optional "which ambassador told you about us" box on both forms.
// Saved to ambassador_referrals through submit_referral, which the anon key can
// only call to add a row. Admin reads the list in the portal's Admin tab.
async function saveReferral(kind, data) {
  const ambassador = clip(data.ambassador, 120);
  if (!ambassador) return;
  const p = kind === "family"
    ? { kind, ambassador, person: [clip(data.parent_name, 80), data.student_first_name ? `(student: ${clip(data.student_first_name, 40)})` : ""].filter(Boolean).join(" "),
        person_email: clip(data.email, 200), detail: clip(data.course, 120) }
    : { kind, ambassador, person: clip(data.name, 120), person_email: clip(data.email, 200),
        detail: [clip(data.school, 80), clip(data.grade_year, 40)].filter(Boolean).join(", ") };
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/submit_referral`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p }),
    });
    if (!res.ok) console.log("Ambassador referral not saved. Status:", res.status);
  } catch (err) {
    console.log("Ambassador referral not saved:", err && err.message);
  }
}

// Keeps the profile parts of a tutor application in Supabase, so Admin can fill the
// tutor's profile draft when it creates their login. The photo is copied now, while
// Netlify's link to it still works. The parent or guardian's name and email are kept for
// applicants under 18, so Admin can copy them onto the tutor's login. The
// grades file and the short answer are not sent.
const APP_FIELDS = ["email", "name", "phone", "level", "school", "grade_year", "age_group", "guardian_name", "guardian_email", "birthday", "courses", "languages", "classes",
  "availability", "profile_name", "profile_headline", "profile_bio", "profile_experience",
  "wants_ambassador", "ambassador_bio", "ambassador_why", "ambassador_phone", "ambassador_quota_ack", "no_contact", "heard_from", "heard_other"];
const PHOTO_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/heic": "heic", "image/heif": "heif" };

async function copyPhoto(file) {
  try {
    const url = typeof file === "string" ? file : file && file.url;
    if (!url || !/^https:\/\//.test(url)) return null;
    const res = await fetch(url);
    if (!res.ok) { console.log("Application photo not fetched:", res.status); return null; }
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 10 * 1024 * 1024) return null;
    let type = String((file && file.type) || res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!PHOTO_TYPES[type]) {
      const name = String((file && (file.filename || file.name)) || url).toLowerCase();
      const ext = (name.match(/\.(jpe?g|png|webp|heic|heif)(?:$|\?)/) || [])[1];
      type = ext ? ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif" })[ext] : "";
    }
    if (!PHOTO_TYPES[type]) return null;
    const path = `applications/${require("crypto").randomUUID()}.${PHOTO_TYPES[type]}`;
    const up = await fetch(`${SUPABASE_URL}/storage/v1/object/tutor-applications/${path}`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": type },
      body: buf,
    });
    if (!up.ok) { console.log("Application photo not saved:", up.status, (await up.text()).slice(0, 200)); return null; }
    return path;
  } catch (err) {
    console.log("Application photo not saved:", err && err.message);
    return null;
  }
}

async function saveApplication(data) {
  try {
    const p = {};
    for (const k of APP_FIELDS) if (data[k] != null && typeof data[k] !== "object") p[k] = String(data[k]);
    if (!p.email) return;
    if (!phoneOk(p.phone)) {
      console.log("Application not saved: phone number is missing or not a full number.");
      return;
    }
    addDetails(p, data);
    const photo = await copyPhoto(data.profile_photo);
    if (photo) p.photo_path = photo;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/submit_tutor_application`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p }),
    });
    if (!res.ok) console.log("Application not saved for the profile:", res.status);
  } catch (err) {
    console.log("Application not saved for the profile:", err && err.message);
  }
}

// Applications from the Ambassadors page. Saved for Admin to review; the phone number is
// only ever shown in Admin. No email goes out from here.
const AMB_FIELDS = ["email", "name", "phone", "school", "grade", "bio", "why", "quota_ack"];
async function saveAmbassadorApplication(data) {
  try {
    const p = {};
    for (const k of AMB_FIELDS) if (data[k] != null && typeof data[k] !== "object") p[k] = String(data[k]);
    if (!p.email || !p.name) return;
    addLocation(p, data);
    const photo = await copyPhoto(data.photo);
    if (photo) p.photo_path = photo;
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/submit_ambassador_application`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p }),
    });
    if (!res.ok) console.log("Ambassador application not saved:", res.status);
  } catch (err) {
    console.log("Ambassador application not saved:", err && err.message);
  }
}

// "How did you hear about Thinkr?" on family bookings (Dec 8, 2026). Only the listed answers
// are kept; "Other" keeps what they typed, cut short.
const HEARD_OPTIONS = ["A Facebook group", "Instagram", "TikTok", "Google", "A friend or family member", "My school", "A Thinkr ambassador", "Other"];
function heardFrom(data) {
  const v = String(data.heard_from || "").trim();
  if (!HEARD_OPTIONS.includes(v)) return "";
  if (v !== "Other") return v;
  const other = String(data.heard_other || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
  return other ? `Other: ${other}` : "Other";
}

// Pronouns and nickname (Dec 8, 2026): pronouns are required on the booking form and the tutor
// application; a tutor's show on their card and a student's show to their matched tutor. The nickname
// is optional and only the Thinkr team sees it. "Other" keeps what they typed, cut short.
const PRONOUN_OPTIONS = ["She/her", "He/him", "They/them", "Other", "Prefer not to say"];
function cleanText(v, n) {
  return String(v || "").replace(/[\u0000-\u001f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, n);
}
function pronounsFrom(data) {
  const v = String(data.pronouns || "").trim();
  if (!PRONOUN_OPTIONS.includes(v)) return "";
  if (v !== "Other") return v;
  const other = cleanText(data.pronouns_other, 60);
  return other ? `Other: ${other}` : "Other";
}
// State and city (Dec 8, 2026): required on the booking form and both applications, so Thinkr knows
// everyone's time zone. Only admins see them.
const STATES = ["Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "District of Columbia", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Puerto Rico", "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming", "Outside the US"];
function addLocation(p, data) {
  const st = String(data.state || "").trim();
  if (STATES.includes(st)) p.state = st; else delete p.state;
  const city = cleanText(data.city, 60).replace(/[{}\[\]\\"]/g, "").trim();
  if (city) p.city = city; else delete p.city;
}
function addDetails(p, data) {
  addLocation(p, data);
  const pron = pronounsFrom(data);
  if (pron) p.pronouns = pron; else delete p.pronouns;
  const nick = cleanText(data.nickname, 40);
  if (nick) p.nickname = nick; else delete p.nickname;
}

async function addToBoard(data) {
  const p = {};
  for (const k of BOARD_FIELDS) if (data[k] != null && String(data[k]).trim() !== "") p[k] = String(data[k]).trim();
  // Session packages (3, 5, 10 or 20 sessions) ride along on the tutor type, so the
  // board and Admin show them without a new column.
  const pkg = String(data.package || "").trim();
  if (/^(3|5|10|20) sessions$/.test(pkg) && p.tutor_type) p.tutor_type = `${p.tutor_type.replace(/ \(\$\d+ \/ hour\)$/, "")}, package of ${pkg}`;
  // "Book with [name]" from Our tutors: the tutor they asked for goes at the top of the note, so
  // Admin and the board show it.
  const asked = String(data.preferred_tutor || "").replace(/[^A-Za-z\u00C0-\u024F' -]/g, "").trim().slice(0, 40);
  if (asked) p.needs = `Asked for tutor: ${asked}.` + (p.needs ? " " + p.needs : "");
  // The tutor's id from a "Book with [name]" button, so the booking goes only to them.
  const tid = String(data.preferred_tutor_id || "").trim();
  if (asked && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tid)) p.preferred_tutor_id = tid;
  const heard = heardFrom(data);
  if (heard) p.heard_from = heard;
  addDetails(p, data);
  if (!p.course) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/portal_submit_request`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p }),
    });
    if (!res.ok) { console.log("Session board: request not added. Status:", res.status); return null; }
    const tok = await res.json().catch(() => null);
    return typeof tok === "string" && /^[0-9a-f]{48}$/.test(tok) ? tok : null;
  } catch (err) {
    console.log("Session board: request not added:", err && err.message);
    return null;
  }
}

// New requests: email active tutors so they know to check the board (Dec 4, 2026). Reading the
// tutor list needs SUPABASE_SERVICE_ROLE_KEY in Netlify. Without it, nothing is sent and Cami can
// press "Email tutors" on the request in Admin instead.
// Exact times live on the row as session_slots once the migration is applied.
// The booking form also stores them in availability (S:...) so pricing works before that.
async function saveSlots(token, data) {
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service || !token) return;
  let slots = [];
  try { slots = JSON.parse(data.session_slots || "[]"); } catch (_) { slots = []; }
  if (!Array.isArray(slots) || !slots.length) {
    try { slots = require("../lib/pricing").parseSlots(data.availability); } catch (_) { slots = []; }
  }
  if (!slots.length) return;
  const body = {
    session_slots: slots.map((s) => ({ start: s.start, minutes: Number(s.minutes) || 60 })).slice(0, 8),
  };
  if (data.preferred_time) body.preferred_time = String(data.preferred_time).slice(0, 500);
  if (data.availability) body.availability = String(data.availability).slice(0, 800);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/session_requests?family_token=eq.${token}`, {
      method: "PATCH",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${service}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify(body),
    });
    if (!res.ok) console.log("Exact times not stored on the request:", res.status);
  } catch (err) {
    console.log("Exact times not stored:", err && err.message);
  }
}

async function emailTutors(token) {
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY, key = process.env.RESEND_API_KEY;
  if (!token) return;
  if (!service || !key) { console.log("Tutor alert skipped: SUPABASE_SERVICE_ROLE_KEY or RESEND_API_KEY is not set."); return; }
  try {
    const out = await require("../lib/tutor-alert").alertTutors({ token, bearer: service, resendKey: key });
    console.log("Tutor alert:", JSON.stringify(out));
  } catch (err) {
    console.log("Tutor alert failed:", err && err.message);
  }
}

// Families who send the booking form get a short note so they know it arrived.
function familyLink(token) {
  return token ? "https://thinkr.social/family/#" + token : "";
}

const PORTAL = "https://thinkr.social/portal/?for=family";

// The booking thank-you. Never holds a password: the account part points to the
// separate "set your password" email and the log-in page.
function familySections(first, student, course, direct, token, email, isNew) {
  const who = student ? `${student}'s` : "your";
  return {
    hi: first ? `Hi ${first},` : "Hi,",
    open: `Thank you so much for choosing Thinkr! We got your request for ${who} ${course || "class"}, and we're really glad you're here.`,
    next: direct
      ? "Nothing is charged yet. We sent your request to our tutors with the days and times you picked. When a tutor accepts, we email you a payment link for that tutor's rate, and we say the tutor's level and the amount. Your Google Meet link shows on your family page once you pay."
      : "If you already picked a time for your free 10-minute call, you're all set. Calendly sends you a separate email with the Google Meet link. If you didn't get to pick a time, just reply to this email and we'll set it up.",
    account: `Log in at ${PORTAL} with this email address${email ? ` (${email})` : ""}. That's where you see your sessions, pay and message your tutor.` + (isNew === false ? "" : ` We sent you a separate email with a link to set your password. If that link has expired, tap "Email me the link" on the log-in page and we'll send you a new one.`),
    family: token ? familyLink(token) : "",
    good: [
      "Nothing is charged when you book. You pay after a tutor accepts, with the link we email you. Your Google Meet link shows once you've paid.",
      "Cancel at least 24 hours before a session for a full refund. Later cancellations can't be refunded.",
      "Tutoring sessions are recorded on Google Meet and the recording is shared with you. The free call isn't recorded.",
      "Please keep all messages with your tutor in Thinkr chat.",
      "Questions? Reply to this email or write to jointhinkr@gmail.com. You can also find us on Instagram at @jointhinkr.",
    ],
  };
}

function familyText(first, student, course, direct, token, email, isNew) {
  const t = familySections(first, student, course, direct, token, email, isNew);
  return [
    t.hi, "", t.open, "",
    "WHAT HAPPENS NEXT", t.next, "",
    "YOUR THINKR ACCOUNT", t.account, "",
    ...(t.family ? ["Your family page shows this request and, once it's set, your session details: " + t.family, ""] : []),
    "GOOD TO KNOW", ...t.good.map((g) => "- " + g), "",
    "Thank you again,", "The Thinkr team", "https://thinkr.social",
  ].join("\n");
}

function familyHtml(first, student, course, direct, token, email, isNew) {
  const t = familySections(esc(first), esc(student), esc(course), direct, token, esc(email), isNew);
  const h = (x) => `<p style="margin:22px 0 6px;font-weight:bold;color:#1d2b53">${x}</p>`;
  const acct = t.account.replace(PORTAL, `<a href="${PORTAL}">thinkr.social/portal</a>`);
  const good = t.good.map((g) => `<li style="margin:0 0 6px">${g
    .replace("jointhinkr@gmail.com", '<a href="mailto:jointhinkr@gmail.com">jointhinkr@gmail.com</a>')
    .replace("@jointhinkr.", '<a href="https://www.instagram.com/jointhinkr/">@jointhinkr</a>.')}</li>`).join("");
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a;max-width:560px">` +
    `<p>${t.hi}</p><p>${t.open}</p>` +
    h("What happens next") + `<p style="margin:0">${t.next}</p>` +
    h("Your Thinkr account") + `<p style="margin:0">${acct}</p>` +
    (t.family ? `<p style="margin:12px 0 0"><a href="${t.family}">Open your family page</a> to see this request and, once it's set, your session details.</p>` : "") +
    `<div style="margin-top:28px;padding:16px 18px;background:#f4f1ea;border-radius:10px">` +
    `<p style="margin:0 0 8px;font-weight:bold;color:#1d2b53">Good to know</p><ul style="margin:0;padding-left:18px">${good}</ul></div>` +
    `<p style="margin-top:24px">Thank you again,<br>The Thinkr team<br><a href="https://thinkr.social">thinkr.social</a></p></div>`;
}

async function emailFamily(data, token) {
  const to = String(data.email || "").trim();
  if (!EMAIL_RE.test(to)) return;
  const key = process.env.RESEND_API_KEY;
  if (!key) { console.log("Family email skipped: RESEND_API_KEY is not set."); return; }
  const first = firstName(data.parent_name);
  const student = firstName(data.student_first_name);
  const course = clip(data.course, 80);
  const direct = /direct/i.test(String(data.request_type || ""));
  const isNew = String(data.account_status || "") !== "existing";
  await send(key, to, "Thank you for choosing Thinkr!", familyText(first, student, course, direct, token, to, isNew), familyHtml(first, student, course, direct, token, to, isNew), "Family");
}

// Students under 18 who book themselves (Dec 6, 2026): the parent or guardian they listed gets a link
// to agree to recording. Until they do, the student's family page shows no pay button and no Meet link.
// The link's code is made in the database and read here with the service key, so the student never sees it.
async function guardianLink(familyToken, env = process.env, fetchFn = fetch) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key || !/^[0-9a-f]{48}$/.test(familyToken || "")) return null;
  const h = { apikey: key, Authorization: `Bearer ${key}` };
  try {
    const r = await fetchFn(`${SUPABASE_URL}/rest/v1/session_requests?family_token=eq.${familyToken}&select=id`, { headers: h });
    const id = ((await r.json().catch(() => [])) || [])[0]?.id;
    if (!id) return null;
    const c = await fetchFn(`${SUPABASE_URL}/rest/v1/session_request_contacts?request_id=eq.${id}&select=guardian_token,guardian_email,guardian_name,student_first_name,guardian_consent_at`, { headers: h });
    const row = ((await c.json().catch(() => [])) || [])[0];
    if (!row || !/^[0-9a-f]{48}$/.test(row.guardian_token || "") || row.guardian_consent_at) return null;
    return { url: "https://thinkr.social/family/?consent#" + row.guardian_token, email: String(row.guardian_email || "").trim(),
      name: row.guardian_name, student: row.student_first_name };
  } catch (err) {
    console.log("Guardian link not read:", err && err.message);
    return null;
  }
}

function guardianConsentSections(gFirst, student, course, url) {
  const s = student || "Your student";
  return {
    hi: gFirst ? `Hi ${gFirst},` : "Hi,",
    open: `${s} booked ${course ? course + " " : ""}tutoring with Thinkr and listed you as their parent or guardian. Because ${student || "they"} ${student ? "is" : "are"} under 18, we need your OK before the first session.`,
    what: "Every Thinkr tutoring session takes place on Google Meet and is recorded. After each session, the recording goes on the student's family page, where your family can watch it. Only your family, that tutor and the Thinkr team can open it. We use it to check how sessions go and to confirm a session happened before we pay the tutor.",
    ask: `Please read the details and agree here: ${url}`,
    after: `${s} can pay for and join sessions once you agree. You can withdraw your consent at any time by replying to this email.`,
    url,
  };
}

function guardianConsentText(gFirst, student, course, url) {
  const t = guardianConsentSections(gFirst, student, course, url);
  return [t.hi, "", t.open, "", t.what, "", t.ask, "", t.after, "", "Thank you,", "The Thinkr team", "https://thinkr.social"].join("\n");
}

function guardianConsentHtml(gFirst, student, course, url) {
  const t = guardianConsentSections(esc(gFirst), esc(student), esc(course), url);
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1a1a1a;max-width:560px">` +
    `<p>${t.hi}</p><p>${t.open}</p><p>${t.what}</p>` +
    `<p style="margin:22px 0"><a href="${url}" style="display:inline-block;background:#1d2b53;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:bold">Read and agree</a></p>` +
    `<p>${t.after}</p>` +
    `<p style="margin-top:24px">Thank you,<br>The Thinkr team<br><a href="https://thinkr.social">thinkr.social</a></p></div>`;
}

async function emailGuardianConsent(data, familyToken, env = process.env, fetchFn = fetch) {
  if (String(data.booker_role || "") !== "Student" || String(data.student_age || "") !== "Under 18") return;
  const key = env.RESEND_API_KEY;
  if (!key) { console.log("Guardian consent email skipped: RESEND_API_KEY is not set."); return; }
  const g = await guardianLink(familyToken, env, fetchFn);
  if (!g || !EMAIL_RE.test(g.email)) { console.log("Guardian consent email skipped: no link."); return; }
  const gFirst = firstName(g.name), student = firstName(g.student || data.student_first_name), course = clip(data.course, 80);
  await send(key, g.email, `Please agree to recording for ${student ? student + "'s" : "your student's"} Thinkr sessions`,
    guardianConsentText(gFirst, student, course, g.url), guardianConsentHtml(gFirst, student, course, g.url), "Guardian consent");
}

// Ambassador applicants get a short note that we have their application and what happens next.
function ambassadorText(first) {
  return [
    first ? `Hi ${first},` : "Hi,",
    "",
    "Thank you for applying to be a Thinkr ambassador. We received your application and we read every one.",
    "",
    "If you are approved, you will get an email from us with a link to set up your ambassador login. Our founder will also add you to the ambassador group chat.",
    "",
    "If you have a question in the meantime, just reply to this email or write to jointhinkr@gmail.com. You can also find us on Instagram at @jointhinkr.",
    "",
    "Thank you,",
    "The Thinkr team",
    "https://thinkr.social",
  ].join("\n");
}

function ambassadorHtml(first) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">` +
    ambassadorText(first).split("\n\n").map((p) => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("\n")
      .replace("write to jointhinkr@gmail.com", 'write to <a href="mailto:jointhinkr@gmail.com">jointhinkr@gmail.com</a>')
      .replace("<br>https://thinkr.social</p>", '<br><a href="https://thinkr.social">thinkr.social</a></p>') +
    `</div>`;
}

async function emailAmbassadorApplicant(data) {
  const to = String(data.email || "").trim();
  if (!EMAIL_RE.test(to)) return;
  const key = process.env.RESEND_API_KEY;
  if (!key) { console.log("Ambassador email skipped: RESEND_API_KEY is not set."); return; }
  const first = firstName(data.name);
  await send(key, to, "Thank you for applying to be a Thinkr ambassador", ambassadorText(first), ambassadorHtml(first), "Ambassador applicant");
}

exports.handler = async (event) => {
  try {
    const payload = JSON.parse(event.body || "{}").payload || {};
    // "diagnostic-call" is a free 10-minute call request; "tutor-request" is a direct booking. Both go on the board.
    if (payload.form_name === "diagnostic-call" || payload.form_name === "tutor-request") {
      await saveReferral("family", payload.data || {});
      const token = await addToBoard(payload.data || {});
      await saveSlots(token, payload.data || {});
      await emailFamily(payload.data || {}, token);
      await emailGuardianConsent(payload.data || {}, token);
      await emailTutors(token);
      return { statusCode: 200 };
    }
    if (payload.form_name === "ambassador-application") {
      const data = payload.data || {};
      await saveAmbassadorApplication(data);
      await emailAmbassadorApplicant(data);
      return { statusCode: 200 };
    }
    if (payload.form_name !== "tutor-application") return { statusCode: 200 };

    const data = payload.data || {};
    if (!phoneOk(data.phone)) {
      console.log("Tutor application not saved: phone number is missing or not a full number.");
      return { statusCode: 200 };
    }
    await saveReferral("tutor", data);
    await saveApplication(data);
    const to = String(data.email || "").trim();
    if (!EMAIL_RE.test(to)) return { statusCode: 200 };

    const key = process.env.RESEND_API_KEY;
    if (!key) {
      console.log("Thank-you email skipped: RESEND_API_KEY is not set.");
      return { statusCode: 200 };
    }

    const first = firstName(data.name);
    await send(key, to, SUBJECT, textBody(first), htmlBody(first), "Thank-you");

    // Applicants under 18: also tell the parent or guardian they listed.
    const under18 = String(data.age_group || "").trim() !== "18 or older";
    const gEmail = String(data.guardian_email || "").trim();
    if (under18 && EMAIL_RE.test(gEmail) && gEmail.toLowerCase() !== to.toLowerCase()) {
      const gFirst = firstName(data.guardian_name);
      await send(key, gEmail, `${first || "A student"} applied to tutor with Thinkr`, guardianText(gFirst, first, data), guardianHtml(gFirst, first, data), "Guardian");
    }
  } catch (err) {
    console.log("Thank-you email not sent:", err && err.message);
  }
  return { statusCode: 200 };
};

exports._guardian = { guardianLink, guardianConsentText, guardianConsentHtml, emailGuardianConsent };
