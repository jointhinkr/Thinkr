// Session board (Dec 4, 2026), with the tutor's own sign-in:
//  - action "yes" / "no": answer a request Thinkr asked them to take (Needs you in Admin),
//  - action "pass": the tutor a family asked for says they can't take it.
// Then the Thinkr team gets a short email so Cami knows to act in Admin. The email names the class
// and the tutor's first name only. Needs RESEND_API_KEY; without it the answer still saves.
const M = require("../lib/offer-mail");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(body) });

function uidOf(jwt) {
  try { return JSON.parse(Buffer.from(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString()).sub || ""; } catch (_) { return ""; }
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return json(405, { ok: false, error: "Use POST." });
  const jwt = String(event.headers.authorization || event.headers.Authorization || "").replace(/^Bearer\s+/i, "");
  let b = {};
  try { b = JSON.parse(event.body || "{}"); } catch (_) {}
  const id = String(b.id || ""), action = b.action;
  if (!jwt || !UUID.test(id) || !["yes", "no", "pass"].includes(action)) return json(400, { ok: false, error: "Missing request or sign-in." });
  try {
    // Read the class first, while it's still the tutor's to see.
    let course = "";
    if (action !== "pass") {
      const of = await M.rpc("portal_offers_for_me", {}, jwt);
      const row = of.ok ? (await of.json()).find((x) => x.id === id) : null;
      course = row ? M.course(row) : "";
    } else {
      const bd = await M.rpc("portal_board_v4", {}, jwt);
      const row = bd.ok ? (await bd.json()).find((x) => x.id === id) : null;
      course = row ? M.course(row) : "";
    }
    const res = action === "pass"
      ? await M.rpc("portal_pass_request", { p_id: id }, jwt)
      : await M.rpc("portal_answer_offer", { p_id: id, p_yes: action === "yes", p_meet: action === "yes" && b.meet ? String(b.meet).trim() : null }, jwt);
    if (!res.ok) { const e = await res.json().catch(() => ({})); return json(400, { ok: false, error: e.message || "That didn't save. Reload the board." }); }

    const key = process.env.RESEND_API_KEY, uid = uidOf(jwt);
    if (key) {
      let name = "A tutor";
      try { const [t] = await M.sbGet(`portal_tutors?user_id=eq.${uid}&select=first_name`, jwt); if (t && t.first_name) name = M.firstName(t.first_name); } catch (_) {}
      const what = course || "a booking";
      const line = action === "yes" ? `${name} approved ${what}. Open Needs you in Admin and send it to the family.`
        : action === "no" ? `${name} can't take ${what}. Open Needs you in Admin to pick someone else.`
        : `${name} can't take ${what}, the booking where the family asked for them. Open Needs you in Admin to pick someone else.`;
      await M.send(key, M.TEAM, action === "yes" ? `${name} approved: ${what}` : `${name} can't take: ${what}`, M.teamEmail(line));
    }
    return json(200, { ok: true });
  } catch (err) {
    console.log("Offer answer failed:", err && err.message);
    return json(502, { ok: false, error: "Something went wrong. Reload the board and check before trying again." });
  }
};
