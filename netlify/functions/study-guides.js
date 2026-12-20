// Public preview pages for Made by Thinkr study guides (Dec 5, 2026), at /study-guides/ and /study-guides/<slug>.
// They show the title, the kind and the class only. The file itself stays in the portal's study bank, behind login.
const { page, esc, SUBJECTS } = require("../lib/seo-page");
const { listGuides, FREE_GUIDES } = require("../lib/guides");

// Links a guide to its subject page when the class name clearly matches one.
const MATCH = [["ap-calculus", /calc/i], ["ap-statistics", /statistic/i], ["precalculus", /precalc/i], ["algebra-2", /algebra\s*(2|ii)\b/i],
  ["algebra-1", /algebra\s*(1|i)\b/i], ["geometry", /geometry/i], ["sat", /\bsat\b/i], ["biology", /biolog/i], ["chemistry", /chemist/i],
  ["ap-us-history", /(us|u\.s\.|united states)\s*history|apush/i], ["ap-world-history", /world history/i], ["ap-english-language", /english lang|ap lang/i], ["spanish", /spanish/i]];
const subjectFor = (g) => { const m = MATCH.find(([, re]) => re.test(`${g.class_name} ${g.title}`)); return m && SUBJECTS.find((s) => s.slug === m[0]); };
// "Other" is a leftover file-type label, not something to print. Use the real type when we have one.
const typePhrase = (g) => {
  const kind = String(g.kind || "").trim();
  const key = kind.toLowerCase();
  const title = String(g.title || "");
  if (/flashcards?$/i.test(title.trim()) && (!kind || key === "other" || key === "study guide")) return "Flashcards";
  if (!kind || key === "other" || key === "study guide") return "A study guide";
  if (key === "notes") return "Notes";
  if (key === "slides") return "Slides";
  if (key === "practice problems") return "Practice problems";
  if (/^[A-Za-z][A-Za-z0-9 '&-]{0,40}$/.test(kind)) return kind;
  return "A study guide";
};
const blurb = (g) => `${typePhrase(g)} made by Thinkr for ${g.class_name || "this course"}. Thinkr students open the full guide in the Thinkr portal.`;
const shortClass = (name) => String(name || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
const uniqueTitle = (g, all) => {
  const title = String(g.title || "Study guide").trim() || "Study guide";
  const dup = all.filter((x) => String(x.title || "").trim() === title).length > 1;
  if (!dup) return title;
  const cls = shortClass(g.class_name);
  return cls ? `${title}, ${cls}` : `${title} (${String(g.id).slice(0, 8)})`;
};
const html = (statusCode, body) => ({ statusCode, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300" }, body });

function guidePage(g, all) {
  const subj = subjectFor(g), others = all.filter((x) => x.id !== g.id).slice(0, 8);
  const shown = uniqueTitle(g, all);
  const body = `<span class="badge">Made by Thinkr</span>
<p class="eyebrow">${esc(g.class_name || "Study guide")}</p>
<h1>${esc(shown)}</h1>
<p class="lede">${esc(blurb(g))}</p>
${FREE_GUIDES.includes(g.id) ? `<div class="card">
  <p style="margin-top:0"><strong>This one is free.</strong> Open the whole guide now, no account needed.</p>
  <div class="row"><a class="btn primary" href="/free-worksheet" target="_blank" rel="noopener">Open the free guide</a><a class="btn" href="/#book">Book a session</a></div>
</div>` : `<div class="card">
  <p style="margin-top:0"><strong>How to open it.</strong> The full guide lives in the Thinkr study bank. It opens for students once they've booked and paid for a session, and for Thinkr tutors and ambassadors.</p>
  <div class="row"><a class="btn primary" href="/portal/#studybank">Log in to open it</a><a class="btn" href="/#book">Book a session</a></div>
</div>`}
${subj ? `<h2>${esc(subj.name)} tutoring</h2><p>Want to go over it with someone? Thinkr tutors recently took the course they teach and earned a top grade in it. <a href="/tutoring/${subj.slug}/">See ${esc(subj.name)} tutoring</a>.</p>` : ""}
${others.length ? `<h2>More study guides</h2><ul class="guides">${others.map((x) => `<li><a href="/study-guides/${x.slug}">${esc(uniqueTitle(x, all))}<span>${esc(x.class_name || "")}</span></a></li>`).join("")}</ul>` : ""}
<p class="muted" style="margin-top:28px"><a href="/study-guides/">All study guides</a></p>`;
  return page({ title: `${shown} | Thinkr`, description: blurb(g), path: `/study-guides/${g.slug}`, body });
}

function indexPage(all) {
  const body = `<p class="eyebrow">Made by Thinkr</p>
<h1>Study guides</h1>
<p class="lede">Study guides written by the Thinkr team. Thinkr students open the full guides in the portal once they've booked and paid for a session.</p>
<p><a class="btn primary" href="/free-worksheet" target="_blank" rel="noopener">Try a free worksheet</a> <span class="muted">Our Geometry trig guide is free to open, no account needed.</span></p>
${all.length ? `<ul class="guides">${all.map((g) => `<li><a href="/study-guides/${g.slug}">${esc(uniqueTitle(g, all))}<span>${esc(g.class_name || "")}</span></a></li>`).join("")}</ul>` : `<p>New guides are on the way.</p>`}
<div class="row" style="margin-top:22px"><a class="btn primary" href="/#book">Book a session</a><a class="btn" href="/tutoring/">Tutoring by subject</a></div>`;
  return page({ title: "Study Guides | Thinkr", description: "Study guides made by Thinkr for high school courses. Thinkr students open the full guides in the portal.", path: "/study-guides/", body });
}

exports.handler = async (event) => {
  const slug = String(event.path || "").replace(/^.*\/study-guides\/?/, "").replace(/\/+$/, "").split("/")[0];
  let all;
  try { all = await listGuides(); } catch (e) {
    console.log("study-guides", String(e && e.message));
    return html(503, page({ title: "Study Guides | Thinkr", description: "Study guides made by Thinkr.", path: "/study-guides/", noindex: true, body: `<h1>Study guides</h1><p>This page didn't load. Try again in a minute.</p>` }));
  }
  if (!slug) return html(200, indexPage(all));
  const g = all.find((x) => x.slug === slug) || all.find((x) => slug.endsWith("-" + String(x.id).slice(0, 8)));
  if (!g) return html(404, page({ title: "Not found | Thinkr", description: "This study guide isn't available.", path: "/study-guides/", noindex: true,
    body: `<h1>We couldn't find that study guide</h1><p><a href="/study-guides/">See all study guides</a>.</p>` }));
  if (g.slug !== slug) return { statusCode: 301, headers: { Location: `/study-guides/${g.slug}` }, body: "" };
  return html(200, guidePage(g, all));
};

exports.typePhrase = typePhrase;
exports.blurb = blurb;
exports.uniqueTitle = uniqueTitle;
