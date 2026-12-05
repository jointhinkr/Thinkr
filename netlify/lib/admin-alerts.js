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

module.exports = { runAlerts, describe };
