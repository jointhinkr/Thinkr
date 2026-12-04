// Admin, Needs you (Dec 4, 2026). With Cami's own admin sign-in:
//  - action "offer": save the tutor and first session time she picked, and email that tutor to
//    approve it on their session board,
//  - action "send": once the tutor approved, send it to the family, who approve on their family page.
// Needs RESEND_API_KEY in Netlify. If an email fails, the step is still saved and Admin says so.
const M = require("../lib/offer-mail");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(body) });
const errMsg = async (res, dflt) => { const e = await res.json().catch(() => ({})); return e.message || dflt; };

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { error: "Use POST." });
  const jwt = String(event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
  let b = {};
  try { b = JSON.parse(event.body || "{}"); } catch (_) {}
  const id = String(b.id || "");
  if (!jwt || !UUID.test(id)) return json(400, { error: "Missing booking or sign-in." });
  const key = process.env.RESEND_API_KEY;
  try {
    if (b.action === "offer") {
      const tutor = String(b.tutor || ""), start = new Date(String(b.start || ""));
      if (!UUID.test(tutor) || isNaN(start)) return json(400, { error: "Choose a tutor and a time." });
      const save = await M.rpc("admin_offer_tutor", { p_id: id, p_tutor: tutor, p_start: start.toISOString() }, jwt);
      if (!save.ok) return json(save.status === 401 ? 403 : 400, { error: await errMsg(save, "Couldn't save it.") });
      const [r] = await M.sbGet(`session_requests?id=eq.${id}&select=course,second_course,student_grade,language,availability,price_key,session_minutes,hours_requested,suggested_start`, jwt);
      const [t] = await M.sbGet(`portal_tutors?user_id=eq.${tutor}&select=first_name,email`, jwt);
      const name = M.firstName(t && t.first_name);
      if (!key || !r || !t) return json(200, { ok: true, tutor: name || "the tutor", emailed: false });
      const sent = await M.send(key, t.email, `Thinkr asked you to tutor: ${M.course(r)}`, M.tutorOfferEmail(name, r));
      return json(200, { ok: true, tutor: name || "the tutor", emailed: sent.ok });
    }
    if (b.action === "send") {
      const save = await M.rpc("admin_send_offer", { p_id: id }, jwt);
      if (!save.ok) return json(save.status === 401 ? 403 : 400, { error: await errMsg(save, "Couldn't send it.") });
      const [r] = await M.sbGet(`session_requests?id=eq.${id}&select=course,second_course,requested_tutor,suggested_tutor,suggested_start,family_token,price_key,session_minutes,hours_requested`, jwt);
      const [c] = await M.sbGet(`session_request_contacts?request_id=eq.${id}&select=parent_name,student_first_name,email`, jwt);
      const ids = [r.suggested_tutor, r.requested_tutor].filter(Boolean).join(",");
      const tutors = await M.sbGet(`portal_tutors?user_id=in.(${ids})&select=user_id,first_name,level,one_line`, jwt);
      const t = tutors.find((x) => x.user_id === r.suggested_tutor) || {};
      const asked = r.requested_tutor && r.requested_tutor !== r.suggested_tutor ? tutors.find((x) => x.user_id === r.requested_tutor) : null;
      if (!key || !c) return json(200, { ok: true, emailed: false });
      const v = {
        parent: M.firstName(c.parent_name), student: M.firstName(c.student_first_name), course: M.course(r),
        tutor: M.firstName(t.first_name) || "a Thinkr tutor", level: M.oneLine(t.level, 30), oneLine: M.oneLine(t.one_line, 200),
        asked: asked ? M.firstName(asked.first_name) : "", when: M.whenText(r.suggested_start), length: M.lengthText(r),
        link: "https://thinkr.social/family/#" + r.family_token,
      };
      const sent = await M.send(key, c.email, `Approve ${v.tutor} for ${v.student ? v.student + "'s" : "your"} ${v.course}`, M.familyOfferEmail(v));
      return json(200, { ok: true, emailed: sent.ok });
    }
    return json(400, { error: "Unknown action." });
  } catch (err) {
    console.log("Offer tutor failed:", err && err.message);
    return json(502, { error: "Something went wrong. Reload Admin and check before trying again." });
  }
};
