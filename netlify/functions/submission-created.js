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
    .map((r) => `<tr><td style="padding:4px 16px 4px 0;color:#4a4f6e;vertical-align:top;white-space:nowrap">${r[0]}</td><td style="padding:4px 0">${esc(r[1])}</td></tr>`)
    .join("");
  const inner =
    B.p(esc(B.guardianHello(data.guardian_title, data.guardian_name))) +
    B.p(`${c} applied to tutor with Thinkr and listed you as their parent or guardian. Because ${c2} is under 18, we want you to know what Thinkr is and what happens next.`, true) +
    B.label("What Thinkr is") + B.p(`${ABOUT} You can learn more at <a href="https://thinkr.social" style="color:${B.BLUE}">thinkr.social</a>.`, true) +
    B.box(`What ${child || "the applicant"} sent us`, [], `<table style="border-collapse:collapse;font-size:15px">${rows}</table>`) +
    B.label("What happens next") +
    `<ul style="margin:0 0 20px 0;padding-left:20px">
<li>We review the application within 1 to 3 business days.</li>
<li>We may also hold a short 5 to 10 minute video interview with your teen on Google Meet.</li>
<li>Please fill out this <a href="${esc(consentLink(data))}" style="color:${B.BLUE}">short parent consent form</a>. Nothing moves forward for ${c2} without it.</li>
<li>If ${c2} is accepted, you sign the tutor agreement together.</li>
</ul>` +
    B.p(`If you have any questions, or you did not expect this email, reply to this email or write to us at <a href="mailto:jointhinkr@gmail.com" style="color:${B.BLUE}">jointhinkr@gmail.com</a>.`, true) +
    B.signoff();
  return B.frame({ title: "A note for parents", subtitle: `${child || "Your teen"} applied to tutor with Thinkr.`, inner });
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
const B = require("../lib/brand-mail");
const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFubmpqdnh4cGZreHF6em53bGN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEwNDU1NzMsImV4cCI6MjA5NjYyMTU3M30.UZ_K_WFRf5ceplC1k6CqDJiY2zFpxVwKMbi9G2cTDAM";
const BOARD_FIELDS = ["request_type", "tutor_type", "student_grade", "course", "curriculum", "needs", "language",
  "availability", "preferred_time", "last_minute", "hours", "second_course", "parent_name", "email", "student_first_name", "call_with", "phone", "wanted_at", "test_date",
  "booker_role", "student_age", "student_email", "guardian_name", "guardian_email", "guardian_phone", "student_13",
  "parent_title", "guardian_title"];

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
  "wants_ambassador", "ambassador_bio", "ambassador_why", "ambassador_phone", "ambassador_quota_ack", "no_contact", "heard_from", "heard_other", "username"];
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

async function addToBoard(data, extra) {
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
  if (extra) Object.assign(p, extra);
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

// Exact-time booking (Dec 14, 2026). A direct one-on-one booking (not homework help, not a package) is
// booked at the exact time the family picked. When they pick more than one time, each time becomes its
// own request, so tutors claim each session on its own card. The rows share one booking_group.
function isSlotBooking(data) {
  return /direct/i.test(String(data.request_type || "")) && String(data.hours || "") !== "0.5"
    && !/^(3|5|10|20) sessions$/.test(String(data.package || "").trim());
}
function parseSlots(data, now = Date.now()) {
  let list = [];
  try { list = JSON.parse(String(data.slots || "[]")); } catch (e) { list = []; }
  if (!Array.isArray(list)) list = [];
  const seen = new Set(), out = [];
  for (const x of list.slice(0, 20)) {
    const at = new Date(x && x.at);
    if (isNaN(at) || at.getTime() < now - 36e5 || at.getTime() > now + 366 * 864e5 || seen.has(at.getTime())) continue;
    seen.add(at.getTime());
    out.push({ at: at.toISOString(), label: cleanText(x.label, 80) || at.toISOString() });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}
async function addBooking(data, newId = () => require("crypto").randomUUID()) {
  if (!isSlotBooking(data)) return { tokens: [await addToBoard(data)].filter(Boolean), slots: [] };
  const slots = parseSlots(data);
  if (slots.length < 2) {
    const tok = await addToBoard(data, String(data.wanted_at || "").trim() ? { fixed: "yes" } : null);
    return { tokens: [tok].filter(Boolean), slots: [] };
  }
  const group = newId(), tokens = [];
  for (let i = 0; i < slots.length; i++) {
    const tok = await addToBoard({ ...data, wanted_at: slots[i].at, preferred_time: slots[i].label },
      { booking_group: group, slot_no: String(i + 1), slot_count: String(slots.length), fixed: "yes" });
    if (tok) tokens.push(tok);
  }
  return { tokens, slots };
}

// A parent can add the student's email (Dec 14, 2026). The student gets the same booking emails, and a
// student 13 or older also gets a Thinkr login with it (Cami: 13 and up log in themselves, under 13 their
// parent logs in for them). The login is made by the portal-login-help function, which emails them a
// "set your password" link.
function studentCopy(data) {
  const se = String(data.student_email || "").trim(), pe = String(data.email || "").trim();
  if (!EMAIL_RE.test(se) || se.toLowerCase() === pe.toLowerCase()) return null;
  return { email: se, login: String(data.student_13 || "") === "yes" && !/^student$/i.test(String(data.booker_role || "")) };
}
async function makeStudentLogin(email, fetchFn = fetch) {
  try {
    const res = await fetchFn(`${SUPABASE_URL}/functions/v1/portal-login-help`, {
      method: "POST",
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ email, for: "family" }),
    });
    if (!res.ok) console.log("Student login not made. Status:", res.status);
    return res.ok;
  } catch (err) { console.log("Student login not made:", err && err.message); return false; }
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
function familySections(first, student, course, direct, token, email, isNew, slots, forStudent, hello) {
  const who = student ? `${student}'s` : "your";
  return {
    who,
    hi: hello || (first ? `Hi ${first},` : "Hi,"),
    open: `Thank you so much for choosing Thinkr! We got your request for ${who} ${course || "class"}, and we're really glad you're here.`,
    next: direct
      ? (slots && slots.length > 1
        ? `We've sent your ${slots.length} sessions to our tutors. Each one is booked at the time you picked. As soon as a tutor claims a session, we email you who your tutor is, the price and your payment link. Your Google Meet link shows once you've paid.`
        : "We've sent your booking to our tutors. As soon as a tutor claims it, we email you who your tutor is, the price and your payment link. Your Google Meet link shows once you've paid.")
      : "If you already picked a time for your free 10-minute call, you're all set. Calendly sends you a separate email with the Google Meet link. If you didn't get to pick a time, just reply to this email and we'll set it up.",
    account: forStudent === "copy"
      ? "Your parent booked this for you, and you get the same updates by email. Your parent logs in to Thinkr for you."
      : forStudent === "login"
      ? `Your parent booked this for you, and you get the same updates by email. You can log in at ${PORTAL} with this email address${email ? ` (${email})` : ""}. We sent you a separate email with a link to set your password.`
      : `Log in at ${PORTAL} with this email address${email ? ` (${email})` : ""}. That's where you see your sessions, pay and message your tutor.` + (isNew === false ? "" : ` We sent you a separate email with a link to set your password. If that link has expired, tap "Email me the link" on the log-in page and we'll send you a new one.`),
    sessions: slots && slots.length > 1 ? slots.map((x) => x.label) : [],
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

function familyText(first, student, course, direct, token, email, isNew, slots, forStudent, hello) {
  const t = familySections(first, student, course, direct, token, email, isNew, slots, forStudent, hello);
  return [
    "Thank you for choosing Thinkr!", "", t.hi, "", t.open, "",
    ...(t.sessions.length ? ["YOUR SESSIONS", ...t.sessions.map((x) => "- " + x), ""] : []),
    "WHAT HAPPENS NEXT", t.next, "",
    "YOUR THINKR ACCOUNT", t.account, "",
    ...(t.family ? ["Your family page shows this request and, once it's set, your session details: " + t.family, ""] : []),
    "GOOD TO KNOW", ...t.good.map((g) => "- " + g), "",
    "Thank you again,", "The Thinkr team", "https://thinkr.social",
  ].join("\n");
}

// Branded like the approval emails (Dec 16, 2026, Cami: "that same exact layout").
function familyHtml(first, student, course, direct, token, email, isNew, slots, forStudent, hello) {
  const t = familySections(esc(first), esc(student), esc(course), direct, token, esc(email), isNew, slots, forStudent, hello && esc(hello));
  const acct = t.account.replace(PORTAL, `<a href="${PORTAL}" style="color:${B.BLUE}">thinkr.social/portal</a>`);
  const good = t.good.map((g) => `<li style="margin:0 0 6px 0">${g
    .replace("jointhinkr@gmail.com", `<a href="mailto:jointhinkr@gmail.com" style="color:${B.BLUE}">jointhinkr@gmail.com</a>`)
    .replace("@jointhinkr.", `<a href="https://www.instagram.com/jointhinkr/" style="color:${B.BLUE}">@jointhinkr</a>.`)}</li>`).join("");
  const list = (items) => `<ul style="margin:0;padding-left:20px">${items}</ul>`;
  const inner =
    B.p(t.hi) + B.p(t.open.replace(/^Thank you so much for choosing Thinkr! We got your request for .*?, and we're/, "We're"), true) +
    (t.sessions.length ? B.box("Your sessions", [], list(t.sessions.map((x) => `<li>${esc(x)}</li>`).join(""))) : "") +
    B.label("What happens next") + B.p(t.next, true) +
    B.label("Your Thinkr account") + B.p(acct, true) +
    (t.family ? B.button("Open your family page", t.family) : "") +
    B.box("Good to know", [], list(good)) +
    B.signoff();
  return B.frame({ title: "Thank you for choosing Thinkr!", subtitle: course ? `We got your request for ${t.who} ${course}.` : "We got your request.", inner });
}

async function emailFamily(data, token, slots) {
  const to = String(data.email || "").trim();
  if (!EMAIL_RE.test(to)) return;
  const key = process.env.RESEND_API_KEY;
  if (!key) { console.log("Family email skipped: RESEND_API_KEY is not set."); return; }
  const first = firstName(data.parent_name);
  const student = firstName(data.student_first_name);
  const course = clip(data.course, 80);
  const direct = /direct/i.test(String(data.request_type || ""));
  const isNew = String(data.account_status || "") !== "existing";
  const hello = B.familyHello({ parent_name: data.parent_name, parent_title: data.parent_title, booker_role: data.booker_role });
  await send(key, to, "Thank you for choosing Thinkr!", familyText(first, student, course, direct, token, to, isNew, slots, undefined, hello), familyHtml(first, student, course, direct, token, to, isNew, slots, undefined, hello), "Family");
  // The student's own copy, when the parent added their email. The family page link stays in the parent's email only.
  const sc = studentCopy(data);
  if (!sc) return;
  const mode = sc.login ? "login" : "copy";
  if (sc.login) await makeStudentLogin(sc.email);
  await send(key, sc.email, `${first || "Your parent"} booked Thinkr tutoring for you`, familyText(student, "", course, direct, null, sc.email, true, slots, mode), familyHtml(student, "", course, direct, null, sc.email, true, slots, mode), "Student copy");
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

function guardianConsentSections(gFirst, student, course, url, hello) {
  const s = student || "Your student";
  return {
    hi: hello || (gFirst ? `Hi ${gFirst},` : "Hi,"),
    open: `${s} booked ${course ? course + " " : ""}tutoring with Thinkr and listed you as their parent or guardian. Because ${student || "they"} ${student ? "is" : "are"} under 18, we need your OK before the first session.`,
    what: "Every Thinkr tutoring session takes place on Google Meet and is recorded. After each session, the recording goes on the student's family page, where your family can watch it. Only your family, that tutor and the Thinkr team can open it. We use it to check how sessions go and to confirm a session happened before we pay the tutor.",
    ask: `Please read the details and agree here: ${url}`,
    after: `${s} can pay for and join sessions once you agree. You'll also get a copy of every booking, payment and reminder email, and you can log in at thinkr.social/portal with this email address to see ${student ? student + "'s" : "their"} sessions. You can withdraw your consent at any time by replying to this email.`,
    url,
  };
}

function guardianConsentText(gFirst, student, course, url, hello) {
  const t = guardianConsentSections(gFirst, student, course, url, hello);
  return [t.hi, "", t.open, "", t.what, "", t.ask, "", t.after, "", "Thank you,", "The Thinkr team", "https://thinkr.social"].join("\n");
}

function guardianConsentHtml(gFirst, student, course, url, hello) {
  const t = guardianConsentSections(esc(gFirst), esc(student), esc(course), url, hello && esc(hello));
  const inner = B.p(t.hi) + B.p(t.open) + B.p(t.what, true) + B.button("Read and agree", url) + B.p(t.after, true) + B.signoff();
  return B.frame({ title: "Your OK, please", subtitle: `${student || "Your student"} booked tutoring with Thinkr.`, inner });
}

async function emailGuardianConsent(data, familyToken, env = process.env, fetchFn = fetch) {
  if (String(data.booker_role || "") !== "Student" || String(data.student_age || "") !== "Under 18") return;
  const key = env.RESEND_API_KEY;
  if (!key) { console.log("Guardian consent email skipped: RESEND_API_KEY is not set."); return; }
  const g = await guardianLink(familyToken, env, fetchFn);
  if (!g || !EMAIL_RE.test(g.email)) { console.log("Guardian consent email skipped: no link."); return; }
  const gFirst = firstName(g.name), student = firstName(g.student || data.student_first_name), course = clip(data.course, 80);
  const hello = B.guardianHello(data.guardian_title, g.name);
  await send(key, g.email, `Please agree to recording for ${student ? student + "'s" : "your student's"} Thinkr sessions`,
    guardianConsentText(gFirst, student, course, g.url, hello), guardianConsentHtml(gFirst, student, course, g.url, hello), "Guardian consent");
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
      const { tokens, slots } = await addBooking(payload.data || {});
      const token = tokens[0] || null;
      await emailFamily(payload.data || {}, token, slots);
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
exports._booking = { addBooking, parseSlots, isSlotBooking, studentCopy, familyText, familyHtml };
