// Emails active tutors when a new student request lands on the session board, so they know to
// open the board and claim it (direct bookings) or send it to Thinkr (free calls and classes). Used two ways:
//  - submission-created.js, right after a site booking (needs SUPABASE_SERVICE_ROLE_KEY in Netlify),
//  - tutor-alert.js, when Cami presses "Email tutors" in Admin (uses her own admin sign-in).
// Each request is emailed once (session_requests.tutors_alerted_at). The email shows the class,
// grade, length and times only: never the family's name, email or phone.
const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFubmpqdnh4cGZreHF6em53bGN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEwNDU1NzMsImV4cCI6MjA5NjYyMTU3M30.UZ_K_WFRf5ceplC1k6CqDJiY2zFpxVwKMbi9G2cTDAM";
const FROM = "Thinkr <hello@thinkr.social>";
const REPLY_TO = "jointhinkr@gmail.com";
const BOARD = "https://thinkr.social/portal/?for=tutor#board";
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const esc = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// Same rules as portal_request_level in the database: a booking for a level goes only to tutors at that
// level. "Any available tutor", homework help and anything unclear go to everyone, and so do classes.
function requestLevel(r) {
  const tt = String(r.tutor_type || "").toLowerCase().trim();
  if (r.price_key === "hw" || tt.startsWith("homework help")) return "any";
  if (r.price_key === "group" || r.price_key === "class" || tt.includes("class") || tt.includes("group")) return "class";
  if (tt.startsWith("high school")) return "High school";
  if (tt.startsWith("college")) return "College";
  if (tt.startsWith("graduate")) return "Graduate";
  return "any";
}
const claimable = (r) => r.request_type === "Book a tutor directly" && requestLevel(r) !== "class";
const nextStep = (r) => r.requested_tutor && claimable(r)
  ? "If you can take it, open the session board and claim it. If you can't, just leave it and Thinkr will find them someone else."
  : claimable(r)
    ? "If you can take it, open the session board and claim it. The family already picked the time. The first tutor to claim a booking gets it, and the family is then emailed a payment link for your level's rate."
  : "If you can teach it, open the session board and press Send to Thinkr on the request. We'll confirm the match with you.";
const first = (n) => String(n || "").trim().split(/\s+/)[0].replace(/[<>&"]/g, "").slice(0, 40);

function lengthText(r) {
  if (r.session_minutes === 30) return "30 minutes, homework help";
  const h = r.hours_requested || 1;
  return h === 1 ? "1 hour" : `${h} hours`;
}

function slotBlob(v) { return /^S:\d{4}-\d{2}-\d{2}T/.test(String(v || "")); }
function details(r) {
  return [
    ["Class", r.course + (r.second_course ? ` and ${r.second_course}` : "")],
    ["Grade", r.student_grade],
    ["Length", lengthText(r)],
    ["Tutor", r.tutor_type && !/^homework help/i.test(r.tutor_type) ? r.tutor_type : ""],
    ["Language", r.language && r.language !== "English" ? r.language : ""],
    ["Times that work", r.availability],
    [r.fixed_time ? "Session time" : "First session", r.preferred_time],
    ["All sessions", r.all_times && r.all_times.length > 1 ? r.all_times.join("; ") : ""],
    ["Short notice", r.last_minute ? "Yes, within the next 24 hours" : ""],
    ["Thinkr Gold", r.gold ? "Yes, this family booked 10 or more sessions last month, so their request is at the top of the board" : ""],
  ].filter((x) => x[1]);
}

// Exact-time bookings (Dec 14, 2026): each time is its own card, claimed at that exact time.
function slotNote(r) {
  return (r.all_times && r.all_times.length > 1 ? "Each time is its own card on the session board, so you can claim the ones you can teach. " : "")
    + "The family picked this exact time. Claim it only if you can teach then, or use Offer a different time.";
}

function textBody(name, r) {
  return [
    name ? `Hi ${name},` : "Hi,",
    "",
    r.requested_tutor ? "A new student asked for you on Thinkr. Only you can see this booking." : "A new student just asked for a tutor on Thinkr.",
    "",
    ...details(r).map(([k, v]) => `${k}: ${v}`),
    "",
    ...(r.fixed_time ? [slotNote(r), ""] : []),
    nextStep(r),
    BOARD,
    "",
    "Thank you,",
    "The Thinkr team",
  ].join("\n");
}

function htmlBody(name, r) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">
<p>${name ? `Hi ${esc(name)},` : "Hi,"}</p>
<p>${r.requested_tutor ? "A new student asked for you on Thinkr. Only you can see this booking." : "A new student just asked for a tutor on Thinkr."}</p>
<p>${details(r).map(([k, v]) => `<strong>${esc(k)}:</strong> ${esc(v)}`).join("<br>")}</p>
${r.fixed_time ? `<p>${esc(slotNote(r))}</p>` : ""}
<p>${esc(nextStep(r))}</p>
<p><a href="${BOARD}" style="display:inline-block;background:#2B3FD6;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Open the session board</a></p>
<p>Thank you,<br>The Thinkr team<br><a href="https://thinkr.social">thinkr.social</a></p>
</div>`;
}

// bearer: the service role key or a signed-in admin's session. Both can read and update these tables.
async function alertTutors({ requestId, token, bearer, resendKey, dryRun }) {
  const h = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" };
  const where = requestId ? `id=eq.${encodeURIComponent(requestId)}` : `family_token=eq.${encodeURIComponent(token)}`;
  const cols = "id,status,request_type,tutor_type,price_key,course,second_course,student_grade,session_minutes,hours_requested,language,availability,preferred_time,last_minute,tutors_alerted_at,requested_tutor,booking_group,slot_count,fixed_time";
  const got = await fetch(`${SUPABASE_URL}/rest/v1/session_requests?${where}&select=${cols}`, { headers: h });
  if (!got.ok) return { ok: false, error: `Couldn't read the request (${got.status}).` };
  const r = (await got.json())[0];
  if (!r) return { ok: false, error: "No such request." };
  if (r.status !== "open") return { ok: false, error: "This request isn't open anymore." };
  if (r.tutors_alerted_at) return { ok: true, already: true, sent: 0 };
  if (r.booking_group && r.slot_count > 1) {
    const gq = await fetch(`${SUPABASE_URL}/rest/v1/session_requests?booking_group=eq.${r.booking_group}&status=eq.open&select=preferred_time,slot_no&order=slot_no`, { headers: h }).catch(() => null);
    const rows = gq && gq.ok ? await gq.json().catch(() => []) : [];
    r.all_times = rows.map((x) => String(x.preferred_time || "").trim()).filter(Boolean);
  }
  // Thinkr Gold (10+ paid sessions last month): the email says so in the subject and details. If the check fails, it goes out as usual.
  const gg = await fetch(`${SUPABASE_URL}/rest/v1/rpc/thinkr_request_gold`, { method: "POST", headers: h, body: JSON.stringify({ p_request: r.id }) }).catch(() => null);
  r.gold = gg && gg.ok ? (await gg.json().catch(() => false)) === true : false;

  const tg = await fetch(`${SUPABASE_URL}/rest/v1/portal_tutors?active=eq.true&select=user_id,first_name,email,languages,last_minute,level`, { headers: h });
  if (!tg.ok) return { ok: false, error: `Couldn't read the tutor list (${tg.status}).` };
  let tutors = (await tg.json()).filter((t) => EMAIL_RE.test(String(t.email || "").trim()));
  const lvl = requestLevel(r);
  // A family who asked for one tutor (Book with [name]): only that tutor hears about it.
  if (r.requested_tutor) tutors = tutors.filter((t) => t.user_id === r.requested_tutor);
  else if (lvl !== "any" && lvl !== "class") tutors = tutors.filter((t) => t.level === lvl);
  // Short-notice requests go to tutors who take short-notice sessions, and other languages to tutors
  // who list that language, when anyone does. Otherwise every active tutor hears about it.
  if (!r.requested_tutor && r.last_minute && tutors.some((t) => t.last_minute)) tutors = tutors.filter((t) => t.last_minute);
  const lang = String(r.language || "").toLowerCase();
  if (!r.requested_tutor && lang && lang !== "english" && lang !== "other") {
    const speak = tutors.filter((t) => (t.languages || []).some((l) => String(l).toLowerCase().includes(lang)));
    if (speak.length) tutors = speak;
  }
  if (!tutors.length) return { ok: true, sent: 0, none: true };
  if (dryRun) return { ok: true, dryRun: true, would: tutors.length };

  // Mark it first, so two calls at once can't both send.
  const mark = await fetch(`${SUPABASE_URL}/rest/v1/session_requests?id=eq.${r.id}&tutors_alerted_at=is.null`, {
    method: "PATCH", headers: { ...h, Prefer: "return=representation" }, body: JSON.stringify({ tutors_alerted_at: new Date().toISOString() }),
  });
  const marked = mark.ok ? await mark.json().catch(() => []) : [];
  if (!marked.length) return { ok: true, already: true, sent: 0 };
  // One email covers the whole booking, so the other sessions in it count as sent too.
  if (r.booking_group) await fetch(`${SUPABASE_URL}/rest/v1/session_requests?booking_group=eq.${r.booking_group}&tutors_alerted_at=is.null`, {
    method: "PATCH", headers: h, body: JSON.stringify({ tutors_alerted_at: new Date().toISOString() }),
  }).catch(() => null);

  const subject = `${r.requested_tutor ? "A student asked for you" : r.gold ? "Thinkr Gold request" : "New student request"}: ${String(r.course).replace(/[\r\n]/g, " ").slice(0, 80)}`;
  const batch = tutors.map((t) => ({
    from: FROM, to: [String(t.email).trim()], reply_to: REPLY_TO, subject,
    text: textBody(first(t.first_name), r), html: htmlBody(first(t.first_name), r),
  }));
  let sent = 0;
  for (let i = 0; i < batch.length; i += 100) {
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST", headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" }, body: JSON.stringify(batch.slice(i, i + 100)),
    });
    if (res.ok) sent += Math.min(100, batch.length - i);
    else console.log("Tutor alert batch not sent. Resend status:", res.status);
  }
  if (!sent) {
    // Nothing went out, so let Admin try again.
    await fetch(`${SUPABASE_URL}/rest/v1/session_requests?${r.booking_group ? `booking_group=eq.${r.booking_group}` : `id=eq.${r.id}`}`, { method: "PATCH", headers: h, body: JSON.stringify({ tutors_alerted_at: null }) });
    return { ok: false, error: "The emails didn't send." };
  }
  return { ok: true, sent };
}

module.exports = { alertTutors, textBody, htmlBody, details, requestLevel, SUPABASE_URL, SUPABASE_ANON_KEY };
