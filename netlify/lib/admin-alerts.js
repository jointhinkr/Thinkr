// Admin alert emails (Dec 5, 2026). Every 5 minutes, admin_alert_claim() in Supabase returns what came in since the
// last run (tutor and ambassador applications, new accounts, booking requests, payments, payments to match, tips)
// and the address to send to (site_settings.alert_email, set in Admin). This only reads; it never slows down a
// sign-up, booking or payment. Up to 8 items go out as one email each, more as one list.
const { SUPABASE_URL, send, render, oneLine } = require("./offer-mail");

const ADMIN = "https://thinkr.social/portal/?for=admin#admin";
const SECTION = { tutor_app: "addForm", amb_app: "ambapps", account: "phAdm", request: "requests", payment: "payouts", unmatched: "payouts", tip: "payouts" };
const money = (c) => "$" + (Number(c || 0) / 100).toFixed(Number(c || 0) % 100 ? 2 : 0);
const at = (s) => (s ? " at " + oneLine(s, 80) : "");

// Subject, one or two lines, and the Admin button for one item.
function describe(i) {
  const link = `${ADMIN}/${SECTION[i.kind] || ""}`;
  switch (i.kind) {
    case "tutor_app": return {
      subject: `New tutor application: ${oneLine(i.name, 60)}`,
      lines: [`${oneLine(i.name, 60)} applied to tutor. ${[i.level, i.grade && i.school ? `${oneLine(i.grade, 30)}${at(i.school)}` : oneLine(i.school || i.grade, 80)].filter(Boolean).join(", ")}.`,
        ...(i.ambassador ? ["They also want to be an ambassador."] : [])],
      rows: i.courses ? [["Classes", oneLine(String(i.courses).replace(/\s*[\r\n]+\s*/g, ", "), 200)]] : [],
      button: { label: "Add them in Admin", url: link } };
    case "amb_app": return {
      subject: `New ambassador application: ${oneLine(i.name, 60)}`,
      lines: [`${oneLine(i.name, 60)} applied to be an ambassador${at(i.school)}${i.grade ? `, ${oneLine(i.grade, 30)}` : ""}.`],
      button: { label: "Review it in Admin", url: link } };
    case "account": return {
      subject: "New account on Thinkr",
      lines: [`Someone made a Thinkr account with ${oneLine(i.email, 120)}. It's a student or family login, since it isn't a tutor or ambassador.`],
      button: { label: "See accounts in Admin", url: link } };
    case "request": {
      const what = [i.course, i.second_course].filter(Boolean).map((c) => oneLine(c, 80)).join(" and ") || "a session";
      return {
        subject: `New booking request: ${oneLine(what, 70)}`,
        lines: [`New booking request for ${what}${i.grade ? `, ${oneLine(i.grade, 30)}` : ""}.${i.asked_for ? ` They asked for ${oneLine(i.asked_for, 40)}.` : ""}`],
        rows: [["Type", oneLine(i.request_type, 80)], ["Tutor", oneLine(i.tutor_type, 80)], ["Booked by", i.booker_role ? oneLine(i.booker_role, 30) : ""]].filter((r) => r[1]),
        button: { label: "Open session requests", url: link } };
    }
    case "payment": return {
      subject: `Payment received: ${money(i.amount_cents)}`,
      lines: [`A ${money(i.amount_cents)} payment came in${i.course ? ` for ${oneLine(i.course, 80)}` : ""}${i.package_size ? `, a ${i.package_size}-session package` : ""}.`],
      button: { label: "See payments in Admin", url: link } };
    case "unmatched": return {
      subject: `Payment to match: ${money(i.amount_cents)}`,
      lines: [`A ${money(i.amount_cents)} payment came in that Thinkr couldn't match to a booking. Pick the booking it belongs to in Admin.`],
      button: { label: "Match it in Admin", url: link } };
    case "tip": return {
      subject: `New tip: ${money(i.amount_cents)}`,
      lines: [`A family left a ${money(i.amount_cents)} tip${i.tutor_name ? ` for ${oneLine(i.tutor_name, 40)}` : ""}.`],
      button: { label: "See payouts in Admin", url: link } };
    default: return null;
  }
}

async function claim(env) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/admin_alert_claim`, {
    method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: "{}" });
  if (!res.ok) throw new Error("Supabase " + res.status);
  return res.json();
}

async function runAlerts(env, { max = 8 } = {}) {
  if (!env.RESEND_API_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) return { off: true };
  const data = await claim(env);
  const to = (data && data.to) || "jointhinkr@gmail.com";
  const items = ((data && data.items) || []).map((i) => ({ i, d: describe(i) })).filter((x) => x.d);
  if (!items.length) return { sent: 0 };
  if (items.length <= max) {
    let sent = 0;
    for (const { d } of items) {
      const r = await send(env.RESEND_API_KEY, to, d.subject, render({ hi: "Hi,", lines: d.lines, rows: d.rows || [], button: d.button }));
      if (r.ok) sent++;
    }
    return { sent, items: items.length };
  }
  const r = await send(env.RESEND_API_KEY, to, `${items.length} new things on Thinkr`, render({
    hi: "Hi,", lines: [`${items.length} new things came in on Thinkr:`, ...items.map(({ d }) => d.subject)],
    button: { label: "Open Admin", url: ADMIN } }));
  return { sent: r.ok ? 1 : 0, items: items.length, digest: true };
}

// Safety alerts (Dec 26, 2026): someone in Think Tanks, Thinky or Study Hall may need help, or something was reported.
// Each goes out as its own email, with no names or message text in it. It's marked sent only after the email goes out.
const PLACE = { tanks: "Think Tanks", thinky: "a Thinky chat", hall: "Study Hall" };
function describeSafety(i) {
  const where = PLACE[i.source] || "Thinkr", url = `${ADMIN}/${i.kind !== "report" ? "sfAdm" : "mdAdm"}`;
  if (i.kind === "report") return { subject: `Something was reported in ${where}`, lines: [`Someone reported something in ${where}. Please look at it and decide if it stays up.`], button: { label: "Review it in Admin", url } };
  return { subject: `Please check now: someone may need help (${where})`,
    lines: [i.kind === "crisis" ? `Someone wrote something in ${where} that sounds like they might be in danger. They were shown 988 and 911.` : `Someone reported that a person in ${where} might not be safe. ${i.source === "hall" ? "If the stream is still live, you can end it in Admin." : "It's hidden until you look."}`,
      "Open Admin to see what was written and who to reach. If anyone is in danger right now, call 911."],
    button: { label: "Open it in Admin", url } };
}
async function rpc(env, fn, body) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  if (!res.ok) throw new Error("Supabase " + res.status);
  const t = await res.text(); return t ? JSON.parse(t) : null;
}
async function runSafety(env) {
  if (!env.RESEND_API_KEY || !env.SUPABASE_SERVICE_ROLE_KEY) return { off: true };
  const data = await rpc(env, "thinkr_safety_claim"), to = (data && data.to) || "jointhinkr@gmail.com";
  let sent = 0, failed = 0;
  for (const i of (data && data.items) || []) {
    const d = describeSafety(i);
    // Something urgent also goes to the second adult Cami picked, who may not have a login here.
    if (data.second && i.kind !== "report") await send(env.RESEND_API_KEY, data.second, d.subject, render({ hi: "Hi,", lines: [d.lines[0], "You get this because Thinkr listed you as a second adult to reach. Please check that someone on the Thinkr team is on it. If anyone is in danger right now, call 911."], rows: [] })).catch(() => {});
    const r = await send(env.RESEND_API_KEY, to, d.subject, render({ hi: "Hi,", lines: d.lines, rows: [], button: d.button })).catch(() => ({ ok: false }));
    if (r.ok) { sent++; await rpc(env, "thinkr_safety_sent", { p_id: i.id }); } else failed++;
  }
  return { sent, failed };
}

module.exports = { runAlerts, describe, runSafety, describeSafety };
