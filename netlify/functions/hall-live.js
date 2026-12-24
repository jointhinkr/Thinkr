// Study Hall livestreams (Dec 28, 2026). POST {do: 'join' | 'end', id} with the person's login. The database decides who may come in and as what
// (hall_join, hall_end), then this makes the video pass or closes the room. sweep() runs every 5 minutes from admin-alerts.js.
const { json, whoIs, rpc } = require("../lib/plus-stripe");
const lk = require("../lib/livekit");

async function handler(event, { env = process.env, f = fetch } = {}) {
  if (event.httpMethod !== "POST") return json(405, { ok: false });
  let b; try { b = JSON.parse(event.body || "{}"); } catch { return json(400, { ok: false }); }
  if (!/^[0-9a-f-]{36}$/.test(b.id || "")) return json(400, { ok: false });
  try {
    const me = await whoIs(event, f);
    if (!me) return json(200, { ok: false, why: "login" });
    if (b.do === "end") {
      const ok = await rpc("hall_end", { p_id: b.id }, { auth: me.auth, f });
      if (ok && lk.ready(env)) await lk.deleteRoom(env, b.id, f);
      return json(200, { ok: !!ok });
    }
    if (b.do !== "join") return json(400, { ok: false });
    if (!lk.ready(env)) return json(200, { ok: false, why: "closed" });
    const j = await rpc("hall_join", { p_id: b.id }, { auth: me.auth, f });
    if (!j.ok) return json(200, j);
    if (j.role === "host") await lk.createRoom(env, j.room, j.max, f);
    return json(200, { ok: true, url: env.LIVEKIT_URL, token: lk.pass(env, j.room, j.role, j.identity), role: j.role, stream: j.stream, left: j.left, muted: j.muted });
  } catch (e) {
    console.log("Study Hall:", String(e && e.message).slice(0, 160));
    return json(200, { ok: false, why: "error" });
  }
}

// Closes rooms that ended and removes anyone whose time ran out or who was removed, even if they changed the page.
async function sweep(env, f = fetch) {
  if (!lk.ready(env) || !env.SUPABASE_SERVICE_ROLE_KEY) return { skipped: true };
  const s = await rpc("hall_sweep", {}, { service: env.SUPABASE_SERVICE_ROLE_KEY, f });
  let removed = 0;
  for (const id of s.ended) await lk.deleteRoom(env, id, f).catch((e) => console.log("Study Hall close:", e.message));
  for (const r of s.live) {
    const here = await lk.people(env, r.room, f).catch(() => []);
    for (const p of here) if (!r.allowed.includes(p)) { await lk.remove(env, r.room, p, f).catch(() => {}); removed++; }
  }
  return { ended: s.ended.length, live: s.live.length, removed };
}
exports.handler = (event) => handler(event);
exports._handler = handler;
exports.sweep = sweep;
