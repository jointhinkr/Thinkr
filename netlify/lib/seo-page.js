// Shared layout for the subject pages (built by tools/seo-pages.js) and the study guide previews
// (served by netlify/functions/study-guides.js). Styles live in tutoring-site/seo.css.
const SUBJECTS = require("./subjects");
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function subjectLinks(current) {
  return `<ul class="subjects">${SUBJECTS.map((s) => `<li><a href="/tutoring/${s.slug}/"${s.slug === current ? ' aria-current="page"' : ""}>${esc(s.name)}</a></li>`).join("")}</ul>`;
}

function page({ title, description, path, body, noindex, jsonld }) {
  const url = "https://thinkr.social" + path;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${noindex ? '<meta name="robots" content="noindex">\n' : ""}<link rel="canonical" href="${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:image" content="https://thinkr.social/og.png">
<meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" href="/favicon.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/fonts/fonts.css">
<link rel="stylesheet" href="/seo.css?v=3">
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, "\\u003c")}</script>
` : ""}</head>
<body>
<header class="site"><div class="wrap">
  <a class="logo" href="/" aria-label="Thinkr home">thinkr<span aria-hidden="true">✦</span></a>
  <nav aria-label="Main"><a href="/#how">How it works</a><a href="/#pricing">Pricing</a><a href="/tutoring/">Subjects</a><a href="/#about">About us</a><a href="/portal/">Log in</a></nav>
  <a class="btn primary" href="/#book">Book now</a>
</div></header>
<main><div class="wrap">
${body}
</div></main>
<footer><div class="wrap"><span>Thinkr · Online tutoring from high school and college students. Based in Miami.</span><span class="areas">Online tutoring for families across Miami-Dade, including Coral Gables, Pinecrest, South Miami, Kendall, Doral, Brickell, Coconut Grove, Key Biscayne and Miami Beach.</span><a href="/tutoring/">Subjects</a><a href="/study-guides/">Study guides</a><span class="fhead">For students:</span><a href="/guides/how-to-become-a-tutor-in-high-school/">Become a tutor in high school</a><a href="/guides/jobs-for-high-school-students-miami/">Jobs for high school students</a><a href="/guides/how-to-make-money-as-a-teen/">Make money as a teen</a><a href="/guides/do-you-need-a-certificate-to-tutor/">Do you need a certificate?</a><a href="mailto:jointhinkr@gmail.com">jointhinkr@gmail.com</a><a href="/terms/">Terms and privacy</a></div></footer>
</body>
</html>
`;
}

module.exports = { page, esc, subjectLinks, SUBJECTS };
