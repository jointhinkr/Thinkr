// Every 15 minutes. For a matched session that is still unpaid:
//   - email the family a reminder once, while the session is more than 12 hours away
//   - 12 hours before the start, put the time back on the board so another tutor can claim it
//
// A session claimed inside that 12-hour window is not released the minute it is claimed.
// We still send the reminder, and we only release it once it is within 2 hours of the start
// and it has been claimed for at least 2 hours. That gives a last-minute booking time to pay.
//
// Needs the migration 20261214020000_claim_then_pay.sql (pay_reminded_at, unpaid_released_at).
// If those columns are missing, this logs and does nothing.
// Needs SUPABASE_SERVICE_ROLE_KEY and RESEND_API_KEY.

const { SUPABASE_URL, SUPABASE_ANON_KEY, quoteById } = require("../lib/booking-quote");
const { paymentUrl } = require("../lib/checkout");
const { reminderEmail, whenText, money } = require("../lib/pricing");

const FROM = "Thinkr <hello@thinkr.social>";
const REPLY_TO = "jointhinkr@gmail.com";
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const HOUR = 3600000;

function headers(bearer) {
  return { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${bearer}`, "Content-Type": "application/json", Prefer: "return=minimal" };
}

async function sendMail(key, to, subject, text, fetchFn) {
  const res = await fetchFn("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM, to: [to], reply_to: REPLY_TO, subject, text }),
  });
  return res.ok;
}

async function run({ env = process.env, fetchFn = fetch, now = Date.now() } = {}) {
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  const resend = env.RESEND_API_KEY;
  if (!service || !resend) return { skipped: "missing keys" };

  const soon = new Date(now + 36 * HOUR).toISOString();
  const res = await fetchFn(
    `${SUPABASE_URL}/rest/v1/session_requests?status=eq.matched&session_start=not.is.null&session_start=lte.${encodeURIComponent(soon)}&session_start=gte.${encodeURIComponent(new Date(now).toISOString())}&select=id,session_start,claimed_at,claimed_by,pay_reminded_at,unpaid_released_at,family_token,course,price_key`,
    { headers: headers(service) },
  );
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    if (res.status === 400 && /pay_reminded_at|unpaid_released_at/.test(t)) return { skipped: "migration not applied" };
    throw new Error("list " + res.status);
  }
  const rows = await res.json();
  let reminded = 0;
  let released = 0;

  for (const row of rows) {
    if (row.unpaid_released_at) continue;
    const start = new Date(row.session_start).getTime();
    if (!Number.isFinite(start) || start <= now) continue;
    const until = start - now;
    let loaded;
    try { loaded = await quoteById(row.id, service, fetchFn); } catch (err) {
      console.log("unpaid quote:", err && err.message);
      continue;
    }
    if (!loaded || !loaded.quote || loaded.quote.due <= 0) continue;
    const q = loaded.quote;
    const email = String((loaded.contact && loaded.contact.email) || "").trim();
    const parent = String((loaded.contact && loaded.contact.parent_name) || "").trim().split(/\s+/)[0];
    const pay = await paymentUrl(env, q, row.family_token);
    const claimedAt = row.claimed_at ? new Date(row.claimed_at).getTime() : start;

    const releaseAt = (start - claimedAt) >= 12 * HOUR ? start - 12 * HOUR : start - 2 * HOUR;
    const heldLongEnough = now - claimedAt >= 2 * HOUR;
    if (now >= releaseAt && heldLongEnough && until > 0) {
      const patch = await fetchFn(`${SUPABASE_URL}/rest/v1/session_requests?id=eq.${row.id}&status=eq.matched`, {
        method: "PATCH",
        headers: headers(service),
        body: JSON.stringify({
          status: "open",
          claimed_by: null,
          claimed_at: null,
          matched_at: null,
          session_start: null,
          weekly: false,
          family_emailed_at: null,
          price_key: row.price_key === "hw" ? "hw" : null,
          unpaid_released_at: new Date(now).toISOString(),
          claim_note: "Opened again because the session was still unpaid 12 hours before the start.",
        }),
      });
      if (!patch.ok) { console.log("release failed", patch.status); continue; }
      released++;
      if (EMAIL_RE.test(email)) {
        const when = whenText(row.session_start);
        await sendMail(resend, email, "We opened your session time back up", [
          parent ? `Hi ${parent},` : "Hi,",
          "",
          `We opened the ${when} time back up because the session was still unpaid 12 hours before it started.`,
          "",
          "Your request is with our tutors again. When a tutor accepts, we will email you a new payment link. Nothing has been charged.",
          "",
          "Thank you,",
          "The Thinkr team",
        ].join("\n"), fetchFn);
      }
      if (row.claimed_by) {
        const tutors = await fetchFn(`${SUPABASE_URL}/rest/v1/portal_tutors?user_id=eq.${row.claimed_by}&select=email,first_name`, { headers: headers(service) });
        const tutor = tutors.ok ? (await tutors.json())[0] : null;
        if (tutor && EMAIL_RE.test(String(tutor.email || ""))) {
          const name = String(tutor.first_name || "").split(/\s+/)[0];
          await sendMail(resend, tutor.email, "A session you claimed went back on the board", [
            name ? `Hi ${name},` : "Hi,",
            "",
            `The session you claimed for ${whenText(row.session_start)} was not paid, so we put it back on the board. You do not need to do anything.`,
            "",
            "Thank you,",
            "The Thinkr team",
          ].join("\n"), fetchFn);
        }
      }
      continue;
    }

    if (!row.pay_reminded_at && until > 12 * HOUR && until <= 36 * HOUR) {
      if (!EMAIL_RE.test(email)) continue;
      const body = reminderEmail(q, { parent, payUrl: pay.url, familyUrl: pay.familyUrl });
      const ok = await sendMail(resend, email, body.subject, body.text, fetchFn);
      if (!ok) continue;
      await fetchFn(`${SUPABASE_URL}/rest/v1/session_requests?id=eq.${row.id}`, {
        method: "PATCH",
        headers: headers(service),
        body: JSON.stringify({ pay_reminded_at: new Date(now).toISOString() }),
      });
      reminded++;
    }
  }
  return { checked: rows.length, reminded, released };
}

exports.handler = async () => {
  try {
    const r = await run();
    console.log("Unpaid hold:", JSON.stringify(r));
    return { statusCode: 200, body: JSON.stringify(r) };
  } catch (e) {
    console.log("Unpaid hold failed:", e.message);
    return { statusCode: 500, body: "failed" };
  }
};

exports.run = run;
