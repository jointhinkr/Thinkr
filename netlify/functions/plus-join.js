// Thinkr+ founding list (Dec 10, 2026). The Thinkr+ page posts an email here. We save it with
// thinkr_plus_join (emails are admin-only in the database) and send one short welcome email.
// Someone already on the list gets no second email. Needs RESEND_API_KEY in Netlify's environment.
// Every welcome carries a leave link (/thinkr-plus/leave, see plus-leave.js) and says they can reply STOP.
const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_KEY = "sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
const FROM = "Thinkr <hello@thinkr.social>";
const REPLY_TO = "jointhinkr@gmail.com";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const leaveUrl = (t) => (t && UUID_RE.test(t) ? `https://thinkr.social/thinkr-plus/leave?t=${t}` : "");
const EMAIL_RE = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;

const json = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(body) });
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

function welcome(r, plan) {
  const price = plan === "yearly" ? "$85 a year" : "$7.99 a month";
  const n = typeof r.left === "number" ? 100 - r.left : null;
  const founding = !!r.founding;
  const lines = founding
    ? [
        n ? `Your Thinkr+ founding spot is saved. You're founding member ${n} of 100.` : "Your Thinkr+ founding spot is saved.",
        `Your price is ${price}, and it stays that way for as long as you're a member.`,
        "You don't pay anything now. On December 30, we'll email you a link to start.",
      ]
    : [
        "You're on the Thinkr+ list.",
        "All 100 founding spots are taken, so we'll email you when Thinkr+ opens. It will be $10.99 a month or $120 a year.",
      ];
  const soon = "Coming in early 2027: Thinkr Arena, trivia games built around your classes, and Study Hall, live study rooms with a shared focus timer. Both are part of Thinkr+.";
  const free = "Want something to study with now? Our Geometry right triangles and trig guide is free to open:";
  const freeUrl = "https://thinkr.social/free-worksheet";
  const foot = "If you didn't sign up for Thinkr+, you can ignore this email. We won't email you again until Thinkr+ opens.";
  const out = leaveUrl(r.leave_token);
  const stop = out ? "To leave the list, reply STOP or use this link:" : "To leave the list, reply STOP.";
  const text = ["Hi,", "", ...lines.flatMap((l) => [l, ""]), soon, "", free, freeUrl, "", foot, stop, ...(out ? [out] : []), "", "The Thinkr team", "https://thinkr.social"].join("\n");
  const html = `<div style="background:#07070D;padding:28px 0;font-family:Arial,Helvetica,sans-serif">
<div style="max-width:520px;margin:0 auto;background:#12111C;border:1px solid #3A3220;border-radius:18px;padding:28px 26px;color:#F5F1E6;font-size:15px;line-height:1.55">
<p style="margin:0 0 18px;font-size:22px;font-weight:800;color:#F7E3A1">Thinkr<span style="color:#E9C46A">+</span> &#10022;</p>
<p style="margin:0 0 14px">Hi,</p>
${lines.map((l) => `<p style="margin:0 0 14px">${esc(l)}</p>`).join("\n")}
<p style="margin:0 0 14px;padding:12px 14px;border-radius:12px;background:#1B1730;border:1px solid #3B2F6E;color:#E6DFFF">${esc(soon)}</p>
<p style="margin:0 0 18px">${esc(free)}</p>
<p style="margin:0 0 22px"><a href="${freeUrl}" style="display:inline-block;background:#E9C46A;color:#140F03;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">Open the free guide</a></p>
<p style="margin:0 0 14px;color:#B9B3A3;font-size:13px">${esc(foot)} ${out ? `To leave the list, reply STOP or <a href="${out}" style="color:#E9C46A">click here</a>.` : "To leave the list, reply STOP."}</p>
<p style="margin:0;color:#B9B3A3">The Thinkr team<br><a href="https://thinkr.social/#plus" style="color:#E9C46A">thinkr.social</a></p>
</div></div>`;
  return { subject: founding ? "Your Thinkr+ founding spot is saved" : "You're on the Thinkr+ list", text, html, out };
}

async function handler(event, deps = {}) {
  const f = deps.fetch || fetch, env = deps.env || process.env;
  if (event.httpMethod !== "POST") return json(405, { ok: false, error: "Use POST." });
  let b; try { b = JSON.parse(event.body || "{}"); } catch (e) { return json(400, { ok: false, error: "Enter a real email address." }); }
  if (b.website) return json(200, { ok: true, status: "list", founding: false });
  const email = String(b.email || "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 254) return json(400, { ok: false, error: "Enter a real email address." });
  const who = b.who === "parent" ? "parent" : "student", plan = b.plan === "yearly" ? "yearly" : "monthly";
  let r;
  try {
    const res = await f(`${SUPABASE_URL}/rest/v1/rpc/thinkr_plus_join`, { method: "POST", headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ p_email: email, p_who: who, p_plan: plan }) });
    if (!res.ok) throw new Error("Supabase " + res.status);
    r = await res.json();
  } catch (e) { console.log("Thinkr+ join failed:", e.message); return json(502, { ok: false, error: "That didn't go through. Try again in a minute." }); }
  if (!r || r.ok === false) return json(400, { ok: false, error: (r && r.error) || "Enter a real email address." });
  if (r.status !== "already" && env.RESEND_API_KEY) {
    const m = welcome(r, plan);
    try {
      const s = await f("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ from: FROM, to: [email], reply_to: REPLY_TO, subject: m.subject, text: m.text, html: m.html,
          headers: m.out ? { "List-Unsubscribe": `<${m.out}>, <mailto:${REPLY_TO}?subject=STOP>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } : { "List-Unsubscribe": `<mailto:${REPLY_TO}?subject=STOP>` } }) });
      if (!s.ok) console.log("Thinkr+ welcome not sent. Resend status:", s.status);
    } catch (e) { console.log("Thinkr+ welcome not sent:", e.message); }
  }
  return json(200, { ok: true, status: r.status, founding: !!r.founding, left: r.left });
}
exports.handler = (event) => handler(event);
exports._test = { handler, welcome };
