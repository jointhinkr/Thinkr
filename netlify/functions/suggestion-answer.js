// Family page: approve or say no to the tutor Thinkr found (Needs you, Dec 4, 2026). The family
// link's token is the only key. On yes the match is confirmed and the family gets their pay link
// email right away, the tutor gets a confirmation, and the Thinkr team gets a note. On no, the
// booking goes back to Needs you in Admin. Emails need SUPABASE_SERVICE_ROLE_KEY and RESEND_API_KEY.
const M = require("../lib/offer-mail");
const { sendMatchEmail } = require("./match-email");
const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(body) });
const ORIGINS = ["https://thinkr.social", "https://www.thinkr.social", "https://cozy-faloodeh-d968df.netlify.app"];

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { ok: false });
  const origin = (event.headers && (event.headers.origin || event.headers.Origin)) || "";
  if (origin && !ORIGINS.includes(origin)) return json(403, { ok: false });
  let body = {};
  try { body = JSON.parse(event.body || "{}"); } catch (_) {}
  const token = String(body.token || "");
  if (!/^[0-9a-f]{48}$/.test(token) || typeof body.yes !== "boolean") return json(400, { ok: false });
  const yes = body.yes;
  try {
    const res = await M.rpc("family_answer_suggestion", { p_token: token, p_yes: yes }, M.SUPABASE_ANON_KEY);
    const out = res.ok ? await res.json() : null;
    if (!out || !out.ok) return json(200, { ok: false });
    const service = process.env.SUPABASE_SERVICE_ROLE_KEY, key = process.env.RESEND_API_KEY;
    let mailed = false;
    if (service && key) {
      try {
        const [r] = await M.sbGet(`session_requests?family_token=eq.${token}&select=id,course,second_course,claimed_by,suggested_tutor,session_start,price_key,session_minutes,hours_requested`, service);
        if (yes && r) {
          const m = await sendMatchEmail(r.id, service, key);
          mailed = !m.error;
          if (m.error) console.log("Pay link email not sent:", m.error);
          const [t] = await M.sbGet(`portal_tutors?user_id=eq.${r.claimed_by}&select=first_name,email`, service);
          if (t) await M.send(key, t.email, `Confirmed: ${M.course(r)}`, M.tutorConfirmedEmail(M.firstName(t.first_name), r));
        }
        if (r) {
          let tn = "the tutor";
          try { const [t2] = await M.sbGet(`portal_tutors?user_id=eq.${yes ? r.claimed_by : r.suggested_tutor}&select=first_name`, service); if (t2) tn = M.firstName(t2.first_name); } catch (_) {}
          await M.send(key, M.TEAM, yes ? `Family approved ${tn}: ${M.course(r)}` : `Family said no to ${tn}: ${M.course(r)}`,
            M.teamEmail(yes ? `The family approved ${tn} for ${M.course(r)}. ${mailed ? "Their pay link went out." : "Their pay link email didn't send, so use Email family on the match in Admin."}`
              : `The family said no to ${tn} for ${M.course(r)}. Open Needs you in Admin to pick someone else.`));
        }
      } catch (e) { console.log("Family answer emails failed:", e && e.message); }
    } else console.log("Family answer emails skipped: SUPABASE_SERVICE_ROLE_KEY or RESEND_API_KEY is not set.");
    return json(200, { ok: true, yes, tutor: out.tutor || "", mailed });
  } catch (err) {
    console.log("Suggestion answer failed:", err && err.message);
    return json(502, { ok: false });
  }
};
