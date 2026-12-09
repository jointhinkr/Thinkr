// Made by Thinkr study guides that anyone can preview (title, kind and class only), from public_thinkr_guides().
const { SUPABASE_URL, SUPABASE_ANON_KEY } = require("./offer-mail");

const slugify = (t) => String(t || "guide").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70) || "guide";
const slugOf = (g) => `${slugify(g.title)}-${String(g.id).slice(0, 8)}`;

async function listGuides() {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/public_thinkr_guides`, {
    method: "POST", headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, "Content-Type": "application/json" }, body: "{}" });
  if (!res.ok) throw new Error("Supabase " + res.status);
  const rows = await res.json();
  return (Array.isArray(rows) ? rows : []).map((g) => ({ ...g, slug: slugOf(g) }));
}

module.exports = { listGuides, slugOf, slugify };

// Made by Thinkr guides anyone can open free at /free-worksheet, with no account (Dec 9, 2026).
module.exports.FREE_GUIDES = ["ba962b59-55f0-4468-a387-f2f31d47a052"];
