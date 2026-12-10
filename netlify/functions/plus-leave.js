// Leave the Thinkr+ list (Dec 10, 2026). The welcome email links to /thinkr-plus/leave?t=<token>.
// Opening the link only shows a button, so a mail scanner that opens links can't take anyone off the list.
// Pressing the button (or a mail app's one-click unsubscribe, which posts here) calls thinkr_plus_leave.
// Leaving sets left_at on the row; nothing is deleted.
const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const SUPABASE_KEY = "sb_publishable_dK08uph5F6d0qx146CJi4g_VUDM-pHD";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function page(title, body, status = 200) {
  return {
    statusCode: status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
    body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>${title} | Thinkr+</title><link rel="icon" type="image/png" href="/favicon.png">
<style>
:root{color-scheme:dark}*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:radial-gradient(900px 500px at 50% -10%,#2A1F4D,transparent 60%),#07070D;color:#F5F1E6;
  font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:24px max(16px,env(safe-area-inset-left,0px))}
.box{width:min(100%,460px);background:rgba(20,19,32,.8);border:1px solid rgba(233,196,106,.25);border-radius:22px;padding:32px 26px;text-align:center}
.mark{font-weight:800;font-size:1.4rem;color:#F7E3A1;margin:0 0 14px}.mark span{color:#E9C46A}
h1{font-size:1.45rem;line-height:1.25;margin:0 0 10px}p{margin:0 0 18px;color:#CFC8B6}
button,.btn{display:inline-block;border:0;border-radius:999px;padding:13px 24px;font:700 1rem/1 inherit;cursor:pointer;text-decoration:none;background:linear-gradient(135deg,#F7E3A1,#E9C46A 50%,#B8862B);color:#140F03}
.btn.q{background:transparent;color:#F7E3A1;border:1.5px solid rgba(233,196,106,.4);margin-top:10px}
</style></head><body><main class="box"><p class="mark">Thinkr<span>+</span></p>${body}</main></body></html>`,
  };
}

async function leave(token, f) {
  const res = await f(`${SUPABASE_URL}/rest/v1/rpc/thinkr_plus_leave`, {
    method: "POST", headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" }, body: JSON.stringify({ p_token: token }) });
  if (!res.ok) throw new Error("Supabase " + res.status);
  return (await res.json()) === true;
}

async function handler(event, deps = {}) {
  const f = deps.fetch || fetch;
  const q = event.queryStringParameters || {};
  let token = String(q.t || "");
  if (event.httpMethod === "POST" && !UUID_RE.test(token)) {
    const raw = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString() : String(event.body || "");
    token = new URLSearchParams(raw).get("t") || "";
  }
  if (!UUID_RE.test(token)) {
    return page("Link not found", `<h1>This leave link doesn't work.</h1><p>Reply STOP to your Thinkr+ email and we'll take you off the list.</p><a class="btn q" href="/">Go to Thinkr</a>`, 400);
  }
  if (event.httpMethod === "GET" || event.httpMethod === "HEAD") {
    return page("Leave the list", `<h1>Leave the Thinkr+ list?</h1><p>You won't get any more Thinkr+ emails, and you'll give up your founding spot if you have one.</p>
<form method="post" action="/thinkr-plus/leave?t=${token}"><button type="submit">Take me off the list</button></form>
<a class="btn q" href="/thinkr-plus">Stay on the list</a>`);
  }
  if (event.httpMethod !== "POST") return page("Not allowed", "<h1>That didn't work.</h1>", 405);
  try {
    const ok = await leave(token, f);
    if (!ok) return page("Link not found", `<h1>We couldn't find that spot on the list.</h1><p>If you still get Thinkr+ emails, reply STOP to one and we'll take you off.</p><a class="btn q" href="/">Go to Thinkr</a>`, 404);
  } catch (e) {
    console.log("Thinkr+ leave failed:", e.message);
    return page("Try again", `<h1>That didn't go through.</h1><p>Try again in a minute, or reply STOP to your Thinkr+ email.</p>`, 502);
  }
  return page("You're off the list", `<h1>You're off the Thinkr+ list.</h1><p>We won't email you about Thinkr+ again. If you change your mind, you can join again any time.</p><a class="btn q" href="/thinkr-plus">Back to Thinkr+</a>`);
}

exports.handler = (event) => handler(event);
exports._test = { handler };
