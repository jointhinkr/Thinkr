// Sends a family their "your session is set" email with a link to their family page,
// where they pay and then see the Google Meet link and their tutor's card.
// Called two ways:
//  - from Admin, when Cami confirms a match or presses Email family (reads with her own admin session),
//  - from the session board, right after a tutor claims a booking (Dec 4, 2026, automatic matching).
//    The tutor can't read family details, so the function checks portal_needs_family_email with the
//    tutor's session (only the tutor who claimed it, once) and then reads with SUPABASE_SERVICE_ROLE_KEY.
//    The tutor never gets the family's email back.
// Needs RESEND_API_KEY (and SUPABASE_SERVICE_ROLE_KEY for the tutor path) in Netlify's environment variables.

const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFubmpqdnh4cGZreHF6em53bGN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODEwNDU1NzMsImV4cCI6MjA5NjYyMTU3M30.UZ_K_WFRf5ceplC1k6CqDJiY2zFpxVwKMbi9G2cTDAM";
const FROM = "Thinkr <hello@thinkr.social>";
const REPLY_TO = "jointhinkr@gmail.com";
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const PRICE = { hs: 5000, college: 6500, grad: 7500, group: 3000, class: 3000, hw: 6000 };

const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const esc = (v) => String(v || "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const firstName = (n) => String(n || "").trim().split(/\s+/)[0].replace(/[<>&"]/g, "").slice(0, 40);
const B = require("../lib/brand-mail");
const money = (c) => "$" + (c / 100).toFixed(c % 100 ? 2 : 0);

async function sbGet(path, jwt) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}` } });
  if (!res.ok) throw new Error("Supabase " + res.status);
  return res.json();
}
async function rpc(name, body, jwt) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST", headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${jwt}`, "Content-Type": "application/json" }, body: JSON.stringify(body || {}),
  });
  return res;
}

function whenText(iso) {
  const d = new Date(iso), tz = { timeZone: "America/New_York" };
  return d.toLocaleDateString("en-US", { ...tz, weekday: "long", month: "long", day: "numeric" }) + " at " +
    d.toLocaleTimeString("en-US", { ...tz, hour: "numeric", minute: "2-digit" }) + " Eastern time";
}

const LEVEL = { hs: ["a high school tutor", 5000], college: ["a college tutor", 6500], grad: ["a graduate tutor", 7500] };
const FEE_WHY = "The Thinkr fee helps keep Thinkr running: the website and tutor portal, matching each student with the right tutor, scheduling, secure payments and support. It never comes out of your tutor's pay, and once your family has paid for 10 hours of sessions, it drops off one-hour and longer sessions.";

// The price in words: "$105 ($100 for 2 hours with a college tutor at $50 an hour, plus the $5 Thinkr fee)".
function priceWords(pk, minutes, fee) {
  const len = minutes % 60 ? minutes + " minutes" : minutes === 60 ? "1 hour" : minutes / 60 + " hours";
  if (pk === "hw") { const c = Math.round(6000 * minutes / 60); return fee ? `${money(c + fee)} (${money(c)} for 30-minute homework help, plus the ${money(fee)} Thinkr fee)` : money(c); }
  const lv = LEVEL[pk]; if (!lv) return "";
  const c = Math.round(lv[1] * minutes / 60);
  return `${money(c + fee)} (${money(c)} for ${len} with ${lv[0]} at ${money(lv[1])} an hour${fee ? `, plus the ${money(fee)} Thinkr fee` : ", Thinkr fee waived"})`;
}

function buildText(v) {
  return [
    v.student ? `${v.student}'s session is set` : "Your session is set", "",
    v.hello || (v.parent ? `Hi ${v.parent},` : "Hi,"),
    "",
    `${v.student ? v.student + "'s" : "Your student's"} ${v.first ? "first " : ""}${v.course} session${v.slot ? ` (${v.slot})` : ""} is set${v.tutor ? ` with ${v.tutor}` : ""}${v.levelNote}.`,
    "",
    `When: ${v.when}, ${v.length}${v.weekly ? ", then every week at the same time" : ""}`,
    ...(v.total ? [`Price: ${v.total}`] : []),
    ...(v.feeWhy ? ["", v.feeWhy] : []),
    ...(v.group.length ? ["", "YOUR SESSIONS IN THIS BOOKING", ...v.group.map((g) => "- " + g), ...(v.due ? [`Due now for the sessions that have a tutor: ${v.due}. Pay for each one on your family page: ${v.link}`] : [])] : []),
    "",
    ...(v.prepaid
      ? ["This session is already paid with your homework help package. The Google Meet link is on your family page:", v.link]
      : ["To finish booking, open your family page and pay with Stripe. Once you have paid, the Google Meet link appears on the same page, along with a little about your tutor:", v.link,
         "", "Please pay before the session. If you need to cancel, let us know at least 24 hours ahead for a full refund."]),
    "",
    "If you have a question, just reply to this email or write to jointhinkr@gmail.com.",
    "",
    "Thank you,",
    "The Thinkr team",
    "https://thinkr.social",
  ].join("\n");
}

// Branded like the approval emails (Dec 16, 2026, Cami: "that same exact layout").
function buildHtml(v) {
  const e = { ...v, student: esc(v.student), course: esc(v.course), tutor: esc(v.tutor) };
  const rows = [["When", `${v.when}, ${v.length}${v.weekly ? ", then every week at the same time" : ""}`], ...(v.total ? [["Price", v.total]] : [])];
  const list = v.group.length ? `<p style="margin:12px 0 4px 0;font-weight:700">Your sessions in this booking</p><ul style="margin:0;padding-left:20px">${v.group.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>` +
    (v.due ? `<p style="margin:10px 0 0 0">Due now for the sessions that have a tutor: <b>${esc(v.due)}</b>.</p>` : "") : "";
  const inner =
    B.p(esc(v.hello || (v.parent ? `Hi ${v.parent},` : "Hi,"))) +
    B.p(`${e.student ? e.student + "'s" : "Your student's"} ${v.first ? "first " : ""}${e.course} session${v.slot ? ` (${esc(v.slot)})` : ""} is set${e.tutor ? ` with ${e.tutor}` : ""}${esc(v.levelNote)}.`, true) +
    B.box("Your session", rows, list) +
    (v.feeWhy ? B.small(esc(v.feeWhy)) : "") +
    B.p(v.prepaid ? "This session is already paid with your homework help package. The Google Meet link is on your family page." : "To finish booking, open your family page and pay with Stripe. Once you have paid, the Google Meet link appears on the same page, along with a little about your tutor.", true) +
    B.button("Open your family page", v.link) +
    (v.prepaid ? "" : B.p("Please pay before the session. If you need to cancel, let us know at least 24 hours ahead for a full refund.", true)) +
    B.p(`If you have a question, just reply to this email or write to <a href="mailto:jointhinkr@gmail.com" style="color:${B.BLUE}">jointhinkr@gmail.com</a>.`, true) +
    B.signoff();
  return B.frame({ title: "Your session is set!", subtitle: e.tutor ? `With ${v.tutor}, ${v.when}.` : v.when, inner });
}

// The "session is set" email with the family page link (pay, then Meet link). reader: an admin's
// session or the service role key. Also used by suggestion-answer.js when a family approves a tutor.
async function sendMatchEmail(id, reader, key) {
  const [r] = await sbGet(`session_requests?id=eq.${id}&select=*`, reader);
  if (!r) return { status: 404, error: "That request wasn't found." };
  if (r.status !== "matched" || !r.session_start) return { status: 400, error: "Confirm the match with a time first." };
  const [c] = await sbGet(`session_request_contacts?request_id=eq.${id}&select=*`, reader);
  const to = String((c && c.email) || "").trim();
  if (!EMAIL_RE.test(to)) return { status: 400, error: "This family has no valid email address." };
  const [t] = r.claimed_by ? await sbGet(`portal_tutors?user_id=eq.${r.claimed_by}&select=first_name`, reader) : [];

  const minutes = r.session_minutes || 60;
  const cents = PRICE[r.price_key] ? Math.round((PRICE[r.price_key] * minutes) / 60) : 0;
  // The family page decides the Thinkr fee (homework help $3, loyal families have it waived on one-hour and longer sessions) and whether it's paid already.
  let fv = {};
  try { const f = await rpc("portal_family_view", { p_token: r.family_token }, SUPABASE_ANON_KEY); if (f.ok) fv = (await f.json()) || {}; } catch (_) {}
  const isClass = r.price_key === "group" || r.price_key === "class";
  const fee = isClass ? 0 : Number.isFinite(fv.fee_cents) ? fv.fee_cents : 500;
  const prepaid = (fv.sessions_paid || 0) > 0;
  // A booking with several times (Dec 14, 2026): list every session in it, and what's due now.
  let group = [], due = 0, slot = "";
  if (r.booking_group && r.slot_count > 1) {
    slot = `session ${r.slot_no || 1} of ${r.slot_count}`;
    try {
      const rows = await sbGet(`session_requests?booking_group=eq.${r.booking_group}&select=id,slot_no,status,session_start,wanted_at,price_key,session_minutes,claimed_by&order=slot_no`, reader);
      const ids = rows.map((x) => x.id);
      const paid = ids.length ? await sbGet(`session_payments?request_id=in.(${ids.join(",")})&select=request_id`, reader) : [];
      const paidSet = new Set(paid.map((x) => x.request_id));
      const tids = [...new Set(rows.map((x) => x.claimed_by).filter(Boolean))];
      const tt = tids.length ? await sbGet(`portal_tutors?user_id=in.(${tids.join(",")})&select=user_id,first_name`, reader) : [];
      const tname = Object.fromEntries(tt.map((x) => [x.user_id, firstName(x.first_name)]));
      for (const x of rows) {
        const when = whenText(x.session_start || x.wanted_at);
        const xm = x.session_minutes || 60, xc = PRICE[x.price_key] ? Math.round((PRICE[x.price_key] * xm) / 60) : 0;
        if (x.status === "matched" && x.session_start) {
          const isPaid = paidSet.has(x.id);
          if (!isPaid && xc) due += xc + fee;
          group.push(`${when}: set with ${tname[x.claimed_by] || "your tutor"}, ${isPaid ? "paid" : money(xc + fee)}`);
        } else if (x.status === "open") group.push(`${when}: waiting for a tutor`);
      }
    } catch (_) { group = []; }
  }
  const v = {
    slot, group, due: due ? money(due) : "", first: !slot && !r.fixed_time,
    levelNote: t && LEVEL[r.price_key] ? `, ${LEVEL[r.price_key][0]}` : "",
    feeWhy: fee && !isClass && !prepaid ? FEE_WHY : "",
    parent: firstName(c.parent_name), hello: B.familyHello(c), student: firstName(c.student_first_name), course: [r.course, r.second_course].filter(Boolean).join(" and ").slice(0, 250),
    tutor: t ? firstName(t.first_name) : "", when: whenText(r.session_start), minutes, length: minutes % 60 ? minutes + " minutes" : minutes === 60 ? "1 hour" : minutes / 60 + " hours", weekly: !!r.weekly,
    total: !cents || prepaid ? "" : isClass ? money(cents) + " per student"
      : priceWords(r.price_key, minutes, fee) || (fee ? `${money(cents + fee)} (${money(cents)} for the session plus the ${money(fee)} Thinkr fee)` : `${money(cents)} (Thinkr fee waived)`),
    prepaid,
    link: "https://thinkr.social/family/#" + r.family_token,
  };
  // The student gets a copy when the parent added their email, and the parent gets one when a student
  // under 18 booked (Dec 15, 2026).
  const cc = [...new Set([c && c.student_email, c && c.guardian_email].map((a) => String(a || "").trim().toLowerCase())
    .filter((a) => EMAIL_RE.test(a) && a !== to.toLowerCase()))];
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], ...(cc.length ? { cc } : {}), reply_to: REPLY_TO, subject: v.student ? `${v.student}'s tutoring session is set` : "Your tutoring session is set", text: buildText(v), html: buildHtml(v) }),
  });
  if (!res.ok) return { status: 502, error: "The email didn't send. Resend status " + res.status + "." };
  await fetch(`${SUPABASE_URL}/rest/v1/session_requests?id=eq.${id}`, {
    method: "PATCH",
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${reader}`, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ family_emailed_at: new Date().toISOString() }),
  });
  return { to };
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Use POST." });
  const jwt = String(event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
  let id;
  try { id = JSON.parse(event.body || "{}").id; } catch (_) {}
  if (!jwt || !/^[0-9a-f-]{36}$/.test(String(id || ""))) return json(400, { error: "Missing request or sign-in." });
  const key = process.env.RESEND_API_KEY;
  if (!key) return json(500, { error: "Email isn't set up on the site yet (RESEND_API_KEY is missing)." });
  try {
    const admin = await rpc("is_portal_admin", {}, jwt);
    const isAdmin = admin.ok && (await admin.json()) === true;
    let reader = jwt;
    if (!isAdmin) {
      // A tutor who just claimed this booking: allowed once, and only while the family hasn't been emailed.
      const ok = await rpc("portal_needs_family_email", { p_id: id }, jwt);
      if (!ok.ok || (await ok.json()) !== true) return json(403, { error: "Only the Thinkr team or the tutor who claimed this booking can send this." });
      reader = process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (!reader) return json(500, { error: "The family email isn't set up for tutor claims yet." });
    }

    const out = await sendMatchEmail(id, reader, key);
    if (out.error) return json(out.status || 500, { error: out.error });
    const to = out.to;
    return json(200, isAdmin ? { ok: true, to } : { ok: true });
  } catch (err) {
    console.log("Match email not sent:", err && err.message);
    return json(500, { error: "Something went wrong sending the email. Try again in a minute." });
  }
};

exports.sendMatchEmail = sendMatchEmail;
