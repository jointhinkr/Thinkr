// IndexNow (Dec 9, 2026): after each production deploy, tell Bing (and the other IndexNow search engines)
// which pages exist, so new and changed pages get crawled within hours instead of weeks.
// Netlify runs this automatically when a deploy succeeds. The key below is public by design:
// IndexNow checks it against https://thinkr.social/db1c2f8279e4ddbbae55f701e7fbae91.txt to confirm the ping is ours.
const KEY = "db1c2f8279e4ddbbae55f701e7fbae91";
const HOST = "thinkr.social";

exports.handler = async (event) => {
  try {
    let ctx = "production";
    try { ctx = JSON.parse(event.body || "{}").payload?.context || ctx; } catch (_) {}
    if (ctx !== "production") return { statusCode: 200, body: "skipped: " + ctx };
    const res = await fetch(`https://${HOST}/sitemap.xml`, { headers: { "Cache-Control": "no-cache" } });
    const xml = await res.text();
    const urlList = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim())
      .filter((u) => u.startsWith(`https://${HOST}/`)).slice(0, 10000);
    if (!urlList.length) { console.log("indexnow: no urls in sitemap"); return { statusCode: 200, body: "no urls" }; }
    const ping = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList }),
    });
    console.log("indexnow", ping.status, urlList.length, "urls");
    return { statusCode: 200, body: `indexnow ${ping.status} ${urlList.length}` };
  } catch (e) {
    console.log("indexnow failed", String(e && e.message));
    return { statusCode: 200, body: "failed" };
  }
};
