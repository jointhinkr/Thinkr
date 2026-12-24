// One Thinky message (Dec 27, 2026). The page sends {chat, class, text} with the student's login. thinky_begin in the database checks the
// parent switch, limits, monthly cap and safety words, then this asks the AI, and thinky_finish saves the answer and what it cost.
//
// {plan: {test, days, minutes, note}, class} makes a study plan instead, and {try: true, history, class, free} lets an admin test Thinky from the portal.
//
// Setup: ANTHROPIC_API_KEY (already used by the bio writer). THINKY_MODEL picks the AI model; without it, the default below is used.
const Anthropic = require("@anthropic-ai/sdk");
const { json, whoIs, rpc } = require("../lib/plus-stripe");
const { FORMAT, PLAN_FORMAT, KINDS, system, classNote, context, planNote } = require("../lib/thinky-prompt");

const DEFAULT_MODEL = "claude-haiku-5-5"; // the small one, picked by Cami on Dec 24, 2026
// Dollars per million tokens: input, output, cache read. A model that isn't listed is counted at the highest price here, so the cap still holds.
const PRICE = { "claude-opus-5-6": [4, 20, 0.2], "claude-sonnet-5-6": [2, 10, 0.1], "claude-haiku-5-5": [0.1, 0.5, 0.01] };
function micros(model, u) {
  const [i, o, r] = PRICE[model] || PRICE["claude-opus-5-6"];
  return Math.ceil((u.input_tokens || 0) * i + (u.cache_creation_input_tokens || 0) * i * 1.25 + (u.cache_read_input_tokens || 0) * r + (u.output_tokens || 0) * o);
}

const SORRY = "Thinky got stuck on that one. Your message wasn't counted, so try again in a minute.";
const MOODS = ["happy", "think", "cheer", "nudge"];

async function ask(client, model, b) {
  const keep = { cache_control: { type: "ephemeral" } };
  const params = { model, max_tokens: 4000, output_config: { effort: "low", format: b.plan_days ? PLAN_FORMAT : FORMAT },
    system: [{ type: "text", text: system(b), ...keep }, { type: "text", text: classNote(b), ...keep }, { type: "text", text: b.plan_days ? planNote(b) : context(b) }], messages: b.history };
  // Opus and Sonnet can hand a wrongly refused question to another model in the same call. Haiku can't.
  if (/^claude-(opus|sonnet)-/.test(model)) return client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" });
  return client.messages.create(params);
}

// Links and dashes never reach the page, whatever the AI wrote.
function tidy(s) {
  return String(s || "").replace(/https?:\/\/\S+/gi, "").replace(/\s*[—–]\s*(?=[A-Za-z])/g, ", ").replace(/\n{3,}/g, "\n\n").trim();
}

// Exponents the page can't draw, and anything left over from the guides' own way of writing them.
const UP = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹", "-": "⁻", "−": "⁻", "+": "⁺", n: "ⁿ", x: "ˣ", " ": "" }, DOWN = { 0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉", n: "ₙ", x: "ₓ", a: "ₐ", " ": "" };
function math(s) {
  const small = (t, m) => [...t].every((c) => c in m) ? [...t].map((c) => m[c]).join("") : null;
  return s.replace(/\^\{([^{}]{1,40})\}/g, (_, t) => small(t, UP) || (t.length === 1 ? "^" + t : `^(${t})`)).replace(/_\{([^{}]{1,40})\}/g, (_, t) => small(t, DOWN) || ` (${t})`);
}

// Only days, minutes and guides that were really offered.
function planDays(b, days) {
  const out = b.plan_days.map((d) => ({ date: d.date, tasks: [] }));
  for (const d of Array.isArray(days) ? days : []) {
    const o = out[d.day - 1]; if (!o) continue;
    for (const t of d.tasks || []) {
      const what = math(tidy(t.what)).replace(/\s+/g, " ").slice(0, 140); if (!what || o.tasks.length >= 4) continue;
      const g = (b.guides || [])[t.guide - 1], kind = KINDS.includes(t.kind) && (t.kind !== "arena" || b.arena) ? t.kind : "review";
      o.tasks.push({ what, kind, minutes: Math.min(180, Math.max(5, Math.round(t.minutes) || 10)), ...(g && g.open ? { item: g.id, title: g.title } : {}) });
    }
  }
  return out.filter((d) => d.tasks.length);
}

async function handler(event, { env = process.env, f = fetch, client } = {}) {
  if (event.httpMethod !== "POST") return json(405, { ok: false });
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service || !env.ANTHROPIC_API_KEY) return json(200, { ok: false, why: "closed" });
  let body; try { body = JSON.parse(event.body || "{}"); } catch { return json(400, { ok: false }); }
  if ((event.body || "").length > 9000) return json(200, { ok: false, why: "long" });
  let b, spent = 0;
  try {
    const me = await whoIs(event, f);
    if (!me) return json(200, { ok: false, why: "login" });
    if (body.try) return await tryIt(body, me, { env, f, client, service });
    const pl = body.plan && typeof body.plan === "object" ? body.plan : null;
    b = pl ? await rpc("thinky_plan_begin", { p_class: String(body.class || "").slice(0, 60), p_test: /^\d{4}-\d\d-\d\d$/.test(pl.test || "") ? pl.test : null,
      p_days: (Array.isArray(pl.days) ? pl.days : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6), p_minutes: Math.round(Number(pl.minutes)) || 0, p_note: String(pl.note || "").slice(0, 400) }, { auth: me.auth, f })
      : await rpc("thinky_begin", { p_chat: /^[0-9a-f-]{36}$/.test(body.chat || "") ? body.chat : null, p_class: String(body.class || "").slice(0, 60), p_text: String(body.text || "") }, { auth: me.auth, f });
    if (!b.ok) return json(200, b);
  } catch (e) {
    console.log("Thinky couldn't start:", e.message);
    return json(200, { ok: false, why: "error", error: SORRY });
  }
  const finish = (x) => rpc("thinky_finish", { p: { id: b.id, micros: spent, ...x } }, { service, f });
  try {
    const model = env.THINKY_MODEL || DEFAULT_MODEL;
    // the first message must be the student's
    while (b.history.length && b.history[0].role !== "user") b.history.shift();
    const res = await ask(client || new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 24000, maxRetries: 0 }), model, b);
    spent = micros(model, res.usage || {});
    if (res.stop_reason === "refusal" && b.plan_days) throw new Error("refused");
    if (res.stop_reason === "refusal") {
      const r = await finish({ reply: "I can't help with that one. Want to try a question from your class?", mood: "nudge" });
      return json(200, { ok: true, chat: b.chat, id: r.id, reply: "I can't help with that one. Want to try a question from your class?", mood: "nudge", tutor: false });
    }
    if (res.stop_reason !== "end_turn") throw new Error("stopped: " + res.stop_reason);
    const texts = res.content.filter((c) => c.type === "text"), out = JSON.parse(texts[texts.length - 1].text);
    if (out.danger === true) { await finish({ danger: true }); return json(200, { ok: false, why: "help" }); }
    const reply = math(tidy(out.reply)); if (!reply) throw new Error("empty");
    if (b.plan_days) {
      const days = planDays(b, out.days); if (!days.length) throw new Error("empty plan");
      const saved = await finish({ reply: reply + "\n\nYour plan is saved under **My plan**. Check things off as you go.", mood: "cheer", plan: { folder: b.folder, test_date: b.test_date, days } });
      return json(200, { ok: true, plan: saved.plan });
    }
    const mood = MOODS.includes(out.mood) ? out.mood : "happy", tutor = out.suggest_tutor === true;
    const solved = (b.mistakes || []).some((q) => q.id === out.solved_question_id) ? out.solved_question_id : null;
    const saved = await finish({ reply, mood, tutor, solved, pieces: used(b, out) });
    return json(200, { ok: true, chat: b.chat, id: saved.id, reply, mood, tutor, solved: !!solved, sources: saved.sources || [] });
  } catch (e) {
    console.log("Thinky failed:", e && (e.status || e.name), String(e && e.message).slice(0, 120));
    await finish({ failed: true }).catch(() => {});
    return json(200, { ok: false, why: "error", error: SORRY });
  }
}
const used = (b, out) => [...new Set((out.used_parts || []).map((n) => (b.pieces || [])[n - 1]).filter(Boolean).map((p) => p.id))];

// An admin's test from the portal. Costs what a real message costs, and saves nothing as a student's chat.
async function tryIt(body, me, { env, f, client, service }) {
  const h = (Array.isArray(body.history) ? body.history : []).slice(-17).map((m) => ({ role: m && m.role === "assistant" ? "assistant" : "user", content: String((m && m.content) || "").slice(0, 6000) }));
  while (h.length && h[0].role !== "user") h.shift();
  const b = await rpc("thinky_try", { p_class: String(body.class || "").slice(0, 60), p_history: h, p_free: body.free === true }, { auth: me.auth, f });
  if (!b.ok) return json(200, b);
  const model = env.THINKY_MODEL || DEFAULT_MODEL, res = await ask(client || new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, timeout: 24000, maxRetries: 0 }), model, b), spent = micros(model, res.usage || {});
  await rpc("thinky_try_cost", { p_micros: spent }, { service, f });
  if (res.stop_reason !== "end_turn") return json(200, { ok: false, why: "error", error: "Thinky wouldn't answer that one." });
  const texts = res.content.filter((c) => c.type === "text"), out = JSON.parse(texts[texts.length - 1].text), ids = used(b, out);
  if (out.danger === true) return json(200, { ok: false, why: "help" });
  return json(200, { ok: true, reply: math(tidy(out.reply)), mood: MOODS.includes(out.mood) ? out.mood : "happy", tutor: out.suggest_tutor === true, micros: spent,
    sources: [...new Set(b.pieces.filter((p) => ids.includes(p.id)).map((p) => p.title))], given: b.pieces.map((p) => p.title + (p.heading ? ": " + p.heading : "")) });
}
exports.handler = (event) => handler(event);
exports._handler = handler;
exports._test = { micros, tidy, math, planDays };
