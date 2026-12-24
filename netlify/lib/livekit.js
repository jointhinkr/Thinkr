// LiveKit, the video service behind Study Hall livestreams (Dec 28, 2026). Small signed passes and four room calls, no package needed.
// Setup, only in Netlify's environment variables: LIVEKIT_URL (wss://...), LIVEKIT_API_KEY, LIVEKIT_API_SECRET.
const crypto = require("crypto");
const b64 = (x) => Buffer.from(typeof x === "string" ? x : JSON.stringify(x)).toString("base64url");

const ready = (env) => /^wss:\/\/[a-z0-9.-]+$/i.test(env.LIVEKIT_URL || "") && !!env.LIVEKIT_API_KEY && !!env.LIVEKIT_API_SECRET;

function token(env, video, { identity, ttl = 60, now = Date.now() } = {}) {
  const t = Math.floor(now / 1000), claims = { iss: env.LIVEKIT_API_KEY, nbf: t - 10, exp: t + ttl, video };
  if (identity) claims.sub = identity;
  const head = b64({ alg: "HS256", typ: "JWT" }) + "." + b64(claims);
  return head + "." + crypto.createHmac("sha256", env.LIVEKIT_API_SECRET).update(head).digest("base64url");
}
// Only the tutor's pass can send video, sound or a screen. A student's pass can only watch.
function pass(env, room, role, identity) {
  const host = role === "host";
  return token(env, { roomJoin: true, room, canSubscribe: !host, canPublish: host, canPublishData: false, canUpdateOwnMetadata: false, ...(host ? { canPublishSources: ["camera", "microphone", "screen_share", "screen_share_audio"] } : {}) }, { identity, ttl: 300 });
}
async function call(env, method, body, grant, f = fetch) {
  const r = await f(env.LIVEKIT_URL.replace(/^wss/, "https") + "/twirp/livekit.RoomService/" + method, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token(env, grant) }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
  if (r.status === 404 && method !== "CreateRoom") return {}; // the room is already gone
  if (!r.ok) throw new Error(method + " " + r.status);
  return r.json().catch(() => ({}));
}
module.exports = {
  ready, token, pass,
  createRoom: (env, name, max, f) => call(env, "CreateRoom", { name, empty_timeout: 600, departure_timeout: 120, max_participants: max }, { roomCreate: true }, f),
  deleteRoom: (env, room, f) => call(env, "DeleteRoom", { room }, { roomCreate: true }, f),
  people: async (env, room, f) => ((await call(env, "ListParticipants", { room }, { roomAdmin: true, room }, f)).participants || []).map((p) => p.identity),
  remove: (env, room, identity, f) => call(env, "RemoveParticipant", { room, identity }, { roomAdmin: true, room }, f),
};
