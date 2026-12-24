// Stripe tells us here when Thinkr+ or a cram pack is paid, renewed, cancelled or refunded (Dec 24, 2026).
// plus-checkout makes the webhook in Stripe by itself, so there is no signing secret to copy. What arrives here is only a hint:
// we take the event's id and read that event back from Stripe with our own key, so a made-up request does nothing.
// (If STRIPE_PLUS_WEBHOOK_SECRET is ever set, the signature is checked first too.)
// For a subscription we always ask Stripe how it stands right now, so late or repeated events can't undo a newer one.
const verify = require("../lib/stripe-signature");
const { SITE, stripe, rpc, isLive } = require("../lib/plus-stripe");
const FROM = "Thinkr <hello@thinkr.social>", TEAM = "jointhinkr@gmail.com";
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const day = (d) => new Date(d).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "long", day: "numeric", year: "numeric" });

function mail(title, lines, cta, foot) {
  const text = ["Hi,", "", ...lines.flatMap((l) => [l, ""]), `${cta[0]}: ${cta[1]}`, "", ...(foot ? [foot, ""] : []), "The Thinkr team", SITE].join("\n");
  const html = `<div style="background:#07070D;padding:28px 0;font-family:Arial,Helvetica,sans-serif"><div style="max-width:520px;margin:0 auto;background:#12111C;border:1px solid #3A3220;border-radius:18px;padding:28px 26px;color:#F5F1E6;font-size:15px;line-height:1.55">
<p style="margin:0 0 18px;font-size:22px;font-weight:800;color:#F7E3A1">Thinkr<span style="color:#E9C46A">+</span> &#10022;</p>
<p style="margin:0 0 14px;font-size:19px;font-weight:700">${esc(title)}</p>${lines.map((l) => `<p style="margin:0 0 14px">${esc(l)}</p>`).join("")}
<p style="margin:6px 0 22px"><a href="${cta[1]}" style="display:inline-block;background:#E9C46A;color:#140F03;text-decoration:none;font-weight:bold;padding:12px 22px;border-radius:999px">${esc(cta[0])}</a></p>
${foot ? `<p style="margin:0 0 14px;color:#B9B3A3;font-size:13px">${esc(foot)}</p>` : ""}<p style="margin:0;color:#B9B3A3">The Thinkr team<br><a href="${SITE}" style="color:#E9C46A">thinkr.social</a></p></div></div>`;
  return { subject: title, text, html };
}
const welcomePlus = (r) => mail("Welcome to Thinkr+", ["Your membership is on. The whole Vault is open, along with everything else in Thinkr+.",
  `You're on the ${r.plan === "yearly" ? "yearly plan, $149.99 a year" : "monthly plan, $14.99 a month"}. It renews on ${day(r.period_end)}.`],
  ["Open Thinkr+", `${SITE}/#plus`], "To cancel, go to the Thinkr+ page, log in and press Manage or cancel. You keep Thinkr+ through the time you paid for.");
const welcomeCram = (r) => mail(`Your ${r.class_name} cram pack is open`, [`Everything we have for ${r.class_name} is open for you through ${day(Date.parse(r.expires_at) - 1000)}.`,
  "This was one payment. It doesn't renew."], ["Open my cram pack", `${SITE}/#plus`], "Questions? Reply to this email.");

async function send(env, f, to, m) {
  if (!env.RESEND_API_KEY || !to) return;
  try {
    const r = await f("https://api.resend.com/emails", { method: "POST", headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM, to: [to], reply_to: TEAM, subject: m.subject, text: m.text, html: m.html }) });
    if (!r.ok) console.log("Thinkr+ email not sent. Resend status:", r.status);
  } catch (e) { console.log("Thinkr+ email not sent:", e.message); }
}
const id = (x) => (x && typeof x === "object" ? x.id : x) || "";

async function syncSub(subId, email, ctx) {
  const s = await stripe(ctx.key, "GET", `subscriptions/${encodeURIComponent(subId)}`, { expand: ["customer"] }, { f: ctx.f });
  const it = (s.items && s.items.data && s.items.data[0]) || {}, md = s.metadata || {};
  if (md.thinkr !== "plus") return null; // some other subscription
  const interval = it.price && it.price.recurring && it.price.recurring.interval;
  const end = it.current_period_end || s.current_period_end, start = it.current_period_start || s.current_period_start;
  const r = await rpc("thinkr_plus_sync", { p: { user_id: md.user_id || "", email: email || (s.customer && s.customer.email) || "", customer: id(s.customer), subscription: s.id,
    plan: interval === "year" ? "yearly" : "monthly", status: s.status, period_start: start, period_end: end,
    cancel_at_end: !!(s.cancel_at_period_end || s.cancel_at), livemode: !!s.livemode } }, { service: ctx.service, f: ctx.f });
  if (r && r.welcome) await send(ctx.env, ctx.f, r.email, welcomePlus(r));
  return r;
}

async function handler(event, { env = process.env, f = fetch } = {}) {
  if (event.httpMethod !== "POST") return { statusCode: 405, body: "" };
  const secret = env.STRIPE_PLUS_WEBHOOK_SECRET, service = env.SUPABASE_SERVICE_ROLE_KEY, key = env.STRIPE_PLUS_KEY;
  if (!service || !key) return { statusCode: 503, body: "Not set up" };
  const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "";
  const h = event.headers || {};
  if (secret && !verify(raw, h["stripe-signature"] || h["Stripe-Signature"], secret)) return { statusCode: 400, body: "Bad signature" };
  let evt; try { evt = JSON.parse(raw); } catch (_) { return { statusCode: 400, body: "Bad JSON" }; }
  if (!evt || !/^evt_[A-Za-z0-9_]{4,}$/.test(String(evt.id || ""))) return { statusCode: 400, body: "Not an event" };
  if (!!evt.livemode !== isLive(key)) return { statusCode: 200, body: "Other mode" };
  try { evt = await stripe(key, "GET", `events/${evt.id}`, null, { f }); }
  catch (e) { return e.status === 404 ? { statusCode: 400, body: "No such event" } : { statusCode: 500, body: "Try again" }; }
  const o = (evt.data && evt.data.object) || {}, ctx = { env, f, key, service };
  try {
    if (/^checkout\.session\.(completed|async_payment_succeeded)$/.test(evt.type)) {
      const md = o.metadata || {}, email = (o.customer_details && o.customer_details.email) || o.customer_email || "";
      if (md.thinkr === "plus" && o.subscription) await syncSub(id(o.subscription), email, ctx);
      else if (md.thinkr === "cram") {
        // A 100% off code finishes as "no_payment_required". Anything still "unpaid" waits for async_payment_succeeded.
        if (o.payment_status === "unpaid") return { statusCode: 200, body: "Not paid yet" };
        const r = await rpc("thinkr_cram_record", { p: { user_id: md.user_id, email, class: md.class, test_date: md.test_date, amount: o.amount_total || 0,
          customer: id(o.customer) || null, session: o.id, payment_intent: id(o.payment_intent), livemode: !!o.livemode } }, { service, f });
        if (r && r.welcome) await send(env, f, r.email, welcomeCram(r));
      } else return { statusCode: 200, body: "Not Thinkr+" };
    } else if (/^customer\.subscription\.(created|updated|deleted)$/.test(evt.type)) {
      await syncSub(o.id, "", ctx);
    } else if (evt.type === "charge.refunded") {
      if (o.refunded === true && id(o.payment_intent)) await rpc("thinkr_cram_refund", { p_intent: id(o.payment_intent) }, { service, f });
    } else if (evt.type === "charge.dispute.created") {
      await send(env, f, TEAM, mail("A Thinkr payment was disputed", ["Someone asked their bank to reverse a payment. Stripe shows the details and the date to respond by."], ["Open Stripe disputes", "https://dashboard.stripe.com/disputes"]));
    } else return { statusCode: 200, body: "Ignored" };
  } catch (e) {
    console.log("Thinkr+ webhook failed:", evt.type, e.message);
    return { statusCode: 500, body: "Try again" }; // Stripe sends it again later
  }
  return { statusCode: 200, body: "OK" };
}
exports.handler = (event) => handler(event);
exports._handler = handler;
exports._mail = { welcomePlus, welcomeCram };
