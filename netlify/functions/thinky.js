// One Thinky message (Dec 27, 2026). The page sends {chat, class, text} with the student's login. thinky_begin in the database checks the
// parent switch, limits, monthly cap and safety words, then this asks the AI, and thinky_finish saves the answer and what it cost.
//
// Setup: ANTHROPIC_API_KEY (already used by the bio writer). THINKY_MODEL picks the AI model; without it, the default below is used.
const Anthropic = require("@anthropic-ai/sdk");
const { json, whoIs, rpc } = require("../lib/plus-stripe");
const { SYSTEM, FORMAT, context } = require("../lib/thinky-prompt");

const DEFAULT_MODEL = "claude-opus-5-6";
// Dollars per million tokens: input, output, cache read. A model that isn't listed is counted at the highest price here, so the cap still holds.
const PRICE = { "claude-opus-5-6": [4, 20, 0.2], "claude-sonnet-5-6": [2, 10, 0.1], "claude-haiku-5-5": [0.1, 0.5, 0.01] };
function micros(model, u) {
  const [i, o, r] = PRICE[model] || PRICE[DEFAULT_MODEL];
  return Math.ceil((u.input_tokens || 0) * i + (u.cache_creation_input_tokens || 0) * i * 1.25 + (u.cache_read_input_tokens || 0) * r + (u.output_tokens || 0) * o);
}

const SORRY = "Thinky got stuck on that one. Your message wasn't counted, so try again in a minute.";
const MOODS = ["happy", "think", "cheer", "nudge"];

async function ask(client, model, b) {
  const params = { model, max_tokens: 4000, output_config: { effort: "low", format: FORMAT },
    system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }, { type: "text", text: context(b) }], messages: b.history };
  // Opus and Sonnet can hand a wrongly refused question to another model in the same call. Haiku can't.
  if (/^claude-(opus|sonnet)-/.test(model)) return client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" });
  return client.messages.create(params);
}

// Links and dashes never reach the page, whatever the AI wrote.
function tidy(s) {
  return String(s || "").replace(/https?:\/\/\S+/gi, "").replace(/\s*[—–]\s*(?=[A-Za-z])/g, ", ").replace(/\n{3,}/g, "\n\n").trim();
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
    b = await rpc("thinky_begin", { p_chat: /^[0-9a-f-]{36}$/.test(body.chat || "") ? body.chat : null, p_class: String(body.class || "").slice(0, 60), p_text: String(body.text || "") }, { auth: me.auth, f });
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
    if (res.stop_reason === "refusal") {
      const r = await finish({ reply: "I can't help with that one. Want to try a question from your class?", mood: "nudge" });
      return json(200, { ok: true, chat: b.chat, id: r.id, reply: "I can't help with that one. Want to try a question from your class?", mood: "nudge", tutor: false });
    }
    if (res.stop_reason !== "end_turn") throw new Error("stopped: " + res.stop_reason);
    const texts = res.content.filter((c) => c.type === "text"), out = JSON.parse(texts[texts.length - 1].text);
    if (out.danger === true) { await finish({ danger: true }); return json(200, { ok: false, why: "help" }); }
    const reply = tidy(out.reply); if (!reply) throw new Error("empty");
    const mood = MOODS.includes(out.mood) ? out.mood : "happy", tutor = out.suggest_tutor === true;
    const solved = (b.mistakes || []).some((q) => q.id === out.solved_question_id) ? out.solved_question_id : null;
    const saved = await finish({ reply, mood, tutor, solved });
    return json(200, { ok: true, chat: b.chat, id: saved.id, reply, mood, tutor, solved: !!solved });
  } catch (e) {
    console.log("Thinky failed:", e && (e.status || e.name), String(e && e.message).slice(0, 120));
    await finish({ failed: true }).catch(() => {});
    return json(200, { ok: false, why: "error", error: SORRY });
  }
}
exports.handler = (event) => handler(event);
exports._handler = handler;
exports._test = { micros, tidy };
