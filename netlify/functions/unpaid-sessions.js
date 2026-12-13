// Unpaid sessions (runs every 15 minutes).
//
// Once a tutor has claimed a time, the family gets a reminder to pay if the session
// is still unpaid and it starts in the next day and a half. If it is still unpaid
// 12 hours before the start, and the family had at least 12 hours to pay, the time
// goes back on the session board and we email the family and the tutor.
// A partial payment keeps the time. The family page shows what is left to pay.
//
// Needs the migration supabase/migrations/20261213230000_claim_then_pay.sql
// (requested slots, reminder time, and the database functions this calls).
// Needs SUPABASE_SERVICE_ROLE_KEY and RESEND_API_KEY. Does not touch Stripe.

const { SUPABASE_URL, SUPABASE_ANON_KEY } = require("../lib/tutor-alert");
const { render, firstName, oneLine } = require("../lib/offer-mail");
const P = require("../../tutoring-site/pricing");

const FROM = "Thinkr <hello@thinkr.social>";
const REPLY_TO = "jointhinkr@gmail.com";
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

async function rpc(name, body, key) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  if (!res.ok) throw new Error(name + " " + res.status);
  return res.json();
}

async function send(key, to, subject, body) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject: oneLine(subject, 120), text: body.text, html: body.html }),
  });
  if (!res.ok) console.log("Unpaid email not sent. Resend status:", res.status);
  return res.ok;
}

function familyPage(token) {
  return "https://thinkr.social/family/#" + token;
}

exports.handler = async () => {
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const resend = process.env.RESEND_API_KEY;
  if (!service || !resend) return { statusCode: 200, body: JSON.stringify({ skipped: "missing keys" }) };
  let rows;
  try { rows = await rpc("unpaid_holds_due", {}, service); }
  catch (e) {
    console.log("Unpaid holds not checked. Run the claim-then-pay migration if this is new:", e.message);
    return { statusCode: 200, body: JSON.stringify({ skipped: e.message }) };
  }
  let reminded = 0, released = 0;
  for (const s of Array.isArray(rows) ? rows : []) {
    const when = s.session_start ? P.formatEtLong(s.session_start) : "the time you picked";
    const course = oneLine(s.course, 80);
    const page = familyPage(s.family_token || "");
    try {
      if (s.action === "remind") {
        const claimed = await rpc("mark_unpaid_reminder", { p_id: s.id }, service);
        if (claimed !== true) continue;
        const to = String(s.family_email || "").trim();
        if (!EMAIL_RE.test(to)) continue;
        const body = render({
          hi: s.parent_name ? `Hi ${firstName(s.parent_name)},` : "Hi,",
          lines: [`Your ${course} session on ${when} is still unpaid. Please pay before then so we can keep the time.`],
          rows: [["When", when], ["Price", s.price_text || ""]],
          after: ["If we don't have the payment 12 hours before the session, we free that time so another tutor can take it."],
          button: { label: "Pay for your session", url: page },
        });
        if (await send(resend, to, `Please pay for your Thinkr session on ${when}`, body)) reminded++;
      } else if (s.action === "release") {
        const ok = await rpc("release_unpaid_slot", { p_id: s.id }, service);
        if (ok !== true) continue;
        const fam = String(s.family_email || "").trim();
        const tutor = String(s.tutor_email || "").trim();
        if (EMAIL_RE.test(fam)) {
          const body = render({
            hi: s.parent_name ? `Hi ${firstName(s.parent_name)},` : "Hi,",
            lines: [`We freed the ${course} time on ${when} because it was still unpaid 12 hours before the session.`],
            after: ["Nothing was charged. You can book again whenever you're ready, and a tutor can claim the new time."],
            button: { label: "Book again", url: "https://thinkr.social/#book" },
          });
          await send(resend, fam, `We freed your Thinkr time on ${when}`, body);
        }
        if (EMAIL_RE.test(tutor)) {
          const body = render({
            hi: s.tutor_first_name ? `Hi ${firstName(s.tutor_first_name)},` : "Hi,",
            lines: [`The ${course} session on ${when} went back on the board because the family had not paid 12 hours before.`],
            after: ["You don't need to hold that time. If they book again, it will show on the session board."],
            button: { label: "Open the session board", url: "https://thinkr.social/portal/?for=tutor#board" },
          });
          await send(resend, tutor, `A Thinkr session was unpaid, so the time is free`, body);
        }
        released++;
      }
    } catch (e) {
      console.log("Unpaid session step failed:", e.message);
    }
  }
  const out = { checked: Array.isArray(rows) ? rows.length : 0, reminded, released };
  console.log("Unpaid sessions:", JSON.stringify(out));
  return { statusCode: 200, body: JSON.stringify(out) };
};
