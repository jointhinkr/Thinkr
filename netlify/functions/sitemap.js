// sitemap.xml (Dec 5, 2026): the home page, terms, the subject pages and every Made by Thinkr study guide preview.
// Served at /sitemap.xml through _redirects. If the guides don't load, the rest still goes out.
const SUBJECTS = require("../lib/subjects");
const { GUIDES, AREAS } = require("../lib/seo-extra");
const { listGuides } = require("../lib/guides");
const BUILT = "2026-12-05";

exports.handler = async () => {
  const urls = [["/", BUILT, "weekly", "1.0"], ["/tutoring/", BUILT, "monthly", "0.8"],
    ...SUBJECTS.map((s) => [`/tutoring/${s.slug}/`, BUILT, "monthly", "0.8"]), ["/terms/", "2026-12-04", "monthly", "0.3"], ["/thinkr-plus/", "2026-12-10", "weekly", "0.7"],
    ...AREAS.map((a) => [`/tutoring/${a.slug}/`, "2026-12-09", "monthly", "0.8"]),
    ...GUIDES.map((g) => [`/guides/${g.slug}/`, "2026-12-09", "monthly", "0.6"])];
  try {
    const guides = await listGuides();
    urls.push(["/study-guides/", BUILT, "weekly", "0.5"]);
    for (const g of guides) urls.push([`/study-guides/${g.slug}`, String(g.updated_at || g.created_at || BUILT).slice(0, 10), "monthly", "0.5"]);
  } catch (e) { console.log("sitemap guides", String(e && e.message)); }
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(([p, d, f, pr]) => `  <url><loc>https://thinkr.social${p}</loc><lastmod>${d}</lastmod><changefreq>${f}</changefreq><priority>${pr}</priority></url>`).join("\n")}
</urlset>
`;
  return { statusCode: 200, headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" }, body: xml };
};
