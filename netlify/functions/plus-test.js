// Stripe tests an admin runs from Admin before Thinkr+ opens (Dec 25, 2026). Test key only: with Stripe's real key in, it refuses everything.
// It uses Stripe's own pretend customers on a test clock (no card number, no email address, so nobody is charged or written to) and then checks
// that our database heard about each change through plus-webhook, the same way it will for a real member.
// The page posts { step, phase }: "do" makes the change in Stripe, "check" says whether Stripe and our database agree yet.
const { json, stripe, priceId, ensureWebhook, whoIs, rpc } = require("../lib/plus-stripe");
const { sessionFor } = require("./plus-checkout");
const DB = "https://annjjvxxpfkxqzznwlcv.supabase.co/rest/v1/";
const CLOCK = "Thinkr+ admin test", HOUR = 3600, GOOD = "pm_card_visa", FAILS = "pm_card_chargeCustomerFail";
const say = (m) => { const e = new Error(m); e.say = true; return e; };

function tools({ key, service, me, f }) {
  const S = (method, path, params, idem) => stripe(key, method, path, params, { f, idem });
  const rows = async (method, path) => {
    const r = await f(DB + path, { method, headers: { apikey: service, Authorization: `Bearer ${service}`, Prefer: "return=representation" } });
    if (!r.ok) throw new Error(`Supabase ${r.status}`);
    return r.json();
  };
  const clock = async () => ((await S("GET", "test_helpers/test_clocks", { limit: 100 })).data || []).find((c) => c.name === CLOCK) || null;
  // The two pretend members on the clock, read fresh from Stripe, each with the row our own database has for it.
  async function state() {
    const c = await clock(); if (!c) throw say("Start the tests first.");
    const out = { clock: c };
    for (const cu of (await S("GET", "customers", { test_clock: c.id, limit: 3 })).data || []) {
      const s = ((await S("GET", "subscriptions", { customer: cu.id, status: "all", limit: 3 })).data || [])[0]; if (!s) continue;
      const it = s.items.data[0], paid = (await S("GET", "invoices", { subscription: s.id, limit: 20 })).data || [];
      out[it.price.recurring.interval === "year" ? "yearly" : "monthly"] = { customer: cu.id, id: s.id, status: s.status, end: it.current_period_end, cancel: !!(s.cancel_at_period_end || s.cancel_at),
        paid: paid.filter((i) => i.status === "paid").length, open: paid.find((i) => i.status === "open"),
        ours: (await rows("GET", `thinkr_memberships?stripe_subscription_id=eq.${s.id}&livemode=eq.false&select=plan,status,period_end,cancel_at_end`))[0] || null };
    }
    if (!out.monthly || !out.yearly) throw say("The pretend members aren't there. Clear the test records and start again.");
    return out;
  }
  const same = (m, plan) => !!m.ours && m.ours.plan === plan && m.ours.status === m.status && Math.round(Date.parse(m.ours.period_end) / 1000) === m.end && m.ours.cancel_at_end === m.cancel;
  const card = async (customer, pm) => { const p = await S("POST", `payment_methods/${pm}/attach`, { customer }); await S("POST", `customers/${customer}`, { invoice_settings: { default_payment_method: p.id } }); return p.id; };
  const advance = async (c, to) => { if (c.status !== "ready") throw say("Stripe is still moving its clock. Try again in a moment."); await S("POST", `test_helpers/test_clocks/${c.id}/advance`, { frozen_time: to }); };
  const pack = async (refunded) => (await rows("GET", `thinkr_cram_purchases?user_id=eq.${me.id}&livemode=eq.false&refunded_at=${refunded ? "not.is" : "is"}.null&select=id,stripe_payment_intent&order=created_at.desc&limit=1`))[0];
  return { S, rows, clock, state, same, card, advance, pack };
}

const STEPS = {
  // Stripe takes the exact payment pages we send people to. Nobody pays on them, and they're closed again right away.
  pages: { async do(t, c) {
    await ensureWebhook(c.key, { f: c.f });
    for (const [plan, cents, every] of [["monthly", 1499, "month"], ["yearly", 14999, "year"]]) {
      const s = await t.S("POST", "checkout/sessions", sessionFor({ kind: "plus", plan, me: c.me, price: await priceId(c.key, plan, { f: c.f }) }));
      const li = ((await t.S("GET", `checkout/sessions/${s.id}/line_items`, { limit: 1 })).data || [])[0] || {};
      await t.S("POST", `checkout/sessions/${s.id}/expire`, {});
      if (s.livemode || s.amount_total !== cents || s.currency !== "usd" || !li.price || !li.price.recurring || li.price.recurring.interval !== every) throw say(`The ${plan} page has the wrong price or plan.`);
    }
  }, check: async () => "Monthly opens at $14.99 a month and yearly at $149.99 a year." },
  start: { async do(t, c) {
    if (await t.clock()) throw say("There's a test from before. Clear the test records first.");
    const k = await t.S("POST", "test_helpers/test_clocks", { frozen_time: Math.floor(Date.now() / 1000), name: CLOCK });
    for (const plan of ["monthly", "yearly"]) {
      const cu = await t.S("POST", "customers", { name: `Pretend ${plan} member`, test_clock: k.id, payment_method: GOOD, invoice_settings: { default_payment_method: GOOD } });
      // The monthly one belongs to the admin running this, so "Manage or cancel" can be tried on the Thinkr+ page. The yearly one belongs to nobody.
      await t.S("POST", "subscriptions", { customer: cu.id, items: [{ price: await priceId(c.key, plan, { f: c.f }) }], payment_behavior: "error_if_incomplete",
        metadata: { thinkr: "plus", user_id: plan === "monthly" ? c.me.id : "", plan } });
    }
  }, async check(t) { const s = await t.state(); return s.monthly.status === "active" && s.yearly.status === "active" && t.same(s.monthly, "monthly") && t.same(s.yearly, "yearly") && "A monthly and a yearly membership started, and our database has both."; } },
  renew: { async do(t) { const s = await t.state(); if (s.monthly.status !== "active" || s.monthly.paid !== 1) throw say("This one was already run."); await t.advance(s.clock, s.monthly.end + 2 * HOUR); },
    async check(t) { const s = await t.state(), m = s.monthly; return s.clock.status === "ready" && m.status === "active" && m.paid === 2 && t.same(m, "monthly") && "A month later, monthly renewed and was paid again."; } },
  fail: { async do(t) { const s = await t.state(); if (s.monthly.status !== "active" || s.monthly.paid !== 2) throw say("Run the renewal first."); await t.card(s.monthly.customer, FAILS); await t.advance(s.clock, s.monthly.end + 2 * HOUR); },
    async check(t) { const s = await t.state(), m = s.monthly; return s.clock.status === "ready" && m.status === "past_due" && t.same(m, "monthly") && "The next payment failed, and the member shows as Payment failed."; } },
  fix: { async do(t) { const s = await t.state(), m = s.monthly; if (m.status !== "past_due" || !m.open) throw say("Run the failed payment first."); const pm = await t.card(m.customer, GOOD); await t.S("POST", `invoices/${m.open.id}/pay`, { payment_method: pm }); },
    async check(t) { const m = (await t.state()).monthly; return m.status === "active" && m.paid === 3 && t.same(m, "monthly") && "With a new card, the payment went through and the membership came back."; } },
  // The cancel itself happens on Stripe's own page, opened from "Manage or cancel" on the Thinkr+ page.
  cancelled: { do: async () => {}, async check(t) { const m = (await t.state()).monthly; return m.status === "active" && m.cancel && t.same(m, "monthly") && "Cancelled on Stripe's page. It stays open through the paid month."; } },
  end: { async do(t) { const s = await t.state(); if (!s.monthly.cancel || s.monthly.status !== "active") throw say("Cancel it on the Thinkr+ page first."); await t.advance(s.clock, s.monthly.end + HOUR); },
    async check(t) { const s = await t.state(); return s.clock.status === "ready" && s.monthly.status === "canceled" && s.monthly.ours && s.monthly.ours.status === "canceled" && "The paid month ran out and the membership ended."; } },
  refund: { async do(t) { const p = await t.pack(false); if (!p || !p.stripe_payment_intent) throw say("Buy a cram pack with Stripe's test card first."); await t.S("POST", "refunds", { payment_intent: p.stripe_payment_intent }, `test-refund-${p.id}`); },
    async check(t) { return !(await t.pack(false)) && !!(await t.pack(true)) && "The cram pack was refunded and closed by itself."; } },
  stop: { async do(t) { const y = (await t.state()).yearly; if (y.status !== "canceled") await t.S("DELETE", `subscriptions/${y.id}`); },
    async check(t) { const y = (await t.state()).yearly; return y.status === "canceled" && y.ours && y.ours.status === "canceled" && "The yearly membership was stopped right away."; } },
  // Removes what the tests made: the pretend members in Stripe, their rows here, and this admin's refunded test packs. Rows from real payments can't match.
  clear: { async do(t, c) {
    const k = await t.clock();
    if (k) {
      const ids = [];
      for (const cu of (await t.S("GET", "customers", { test_clock: k.id, limit: 3 })).data || [])
        for (const s of (await t.S("GET", "subscriptions", { customer: cu.id, status: "all", limit: 3 })).data || []) { if (s.status !== "canceled") throw say("Finish the tests first, so nothing is still running."); ids.push(s.id); }
      if (ids.some((x) => !/^sub_[A-Za-z0-9_]+$/.test(x))) throw new Error("odd id");
      if (ids.length) await t.rows("DELETE", `thinkr_memberships?livemode=eq.false&stripe_subscription_id=in.(${ids.join(",")})`);
      await t.S("DELETE", `test_helpers/test_clocks/${k.id}`);
    }
    await t.rows("DELETE", `thinkr_cram_purchases?livemode=eq.false&refunded_at=not.is.null&user_id=eq.${c.me.id}`);
  }, check: async (t) => !(await t.clock()) && "The test records are gone." },
};

async function handler(event, { env = process.env, f = fetch } = {}) {
  if (event.httpMethod !== "POST") return json(405, { ok: false, error: "Use POST." });
  const key = env.STRIPE_PLUS_KEY, service = env.SUPABASE_SERVICE_ROLE_KEY;
  let b; try { b = JSON.parse(event.body || "{}"); } catch (_) { b = {}; }
  const step = Object.prototype.hasOwnProperty.call(STEPS, b.step) ? STEPS[b.step] : null;
  try {
    const me = await whoIs(event, f);
    if (!me || (await rpc("is_portal_admin", {}, { auth: me.auth, f })) !== true) return json(403, { ok: false, error: "Admins only." });
    if (!key || !service) return json(503, { ok: false, error: "Stripe's test key isn't in yet." });
    if (!/^(sk|rk)_test_/.test(key)) return json(409, { ok: false, error: "Stripe's real key is in, so these tests are off." });
    if (!step) return json(400, { ok: false, error: "Pick a test." });
    const c = { key, service, me, f }, t = tools(c);
    if (b.phase === "check") { const note = await step.check(t, c); return json(200, { ok: true, done: !!note, note: note || "" }); }
    await step.do(t, c); return json(200, { ok: true });
  } catch (e) {
    console.log("Thinkr+ test failed:", b.step, e.message);
    return json(e.say ? 409 : 502, { ok: false, error: e.say ? e.message : `Stripe or the database said no (${e.message}).` });
  }
}
exports.handler = (event) => handler(event);
exports._handler = handler;
