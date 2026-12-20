// Builds the subject pages in tutoring-site/tutoring/ from netlify/lib/subjects.js. Run: node tools/seo-pages.js
// Netlify serves the files as they are (there is no build step), so run this and commit after any change to the list.
const fs = require("fs"), path = require("path");
const { page, esc, subjectLinks, SUBJECTS } = require("../netlify/lib/seo-page");
const OUT = path.join(__dirname, "..", "tutoring-site", "tutoring");
const GUIDE_OUT = path.join(__dirname, "..", "tutoring-site", "guides");
const { GUIDES, REASONS, AREAS } = require("../netlify/lib/seo-extra");
const BY_NAME = Object.fromEntries(SUBJECTS.map((x) => [x.name, x.slug]));
const PUBLISHED = "2026-12-09";
const ORG = { "@type": "EducationalOrganization", name: "Thinkr", url: "https://thinkr.social/" };

// Teen guides (Dec 9): how to start tutoring, written for students
function guidePage(g) {
  const sec = g.sections.map((x) => `<h2>${esc(x.h2)}</h2>
${(x.p || []).map((t) => `<p>${esc(t)}</p>`).join("\n")}${x.list ? `\n<ul class="covers">${x.list.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}`).join("\n\n");
  const others = GUIDES.filter((o) => o.slug !== g.slug).map((o) => `<li><a href="/guides/${o.slug}/">${esc(o.h1)}</a></li>`).join("");
  const body = `<p class="eyebrow">For students</p>
<h1>${esc(g.h1)}</h1>
${g.intro.map((t) => `<p class="lede">${esc(t)}</p>`).join("\n")}

${sec}

<div class="row" style="margin-top:28px"><a class="btn primary" href="/#tutors">Become a tutor</a></div>

<h2>More for students</h2>
<ul class="covers">${others}</ul>`;
  const article = { "@context": "https://schema.org", "@type": "Article", headline: g.h1, description: g.description,
    author: { "@type": "Organization", name: "Thinkr", url: "https://thinkr.social/" }, publisher: ORG,
    datePublished: PUBLISHED, dateModified: PUBLISHED, mainEntityOfPage: `https://thinkr.social/guides/${g.slug}/` };
  const jsonld = g.faq ? [article, { "@context": "https://schema.org", "@type": "FAQPage", mainEntity: [{ "@type": "Question", name: g.h1,
    acceptedAnswer: { "@type": "Answer", text: g.intro[0] } }] }] : article;
  return page({ title: g.title, description: g.description, path: `/guides/${g.slug}/`, body, jsonld });
}

// Parent pages by area (Dec 9): Coral Gables, Pinecrest, Kendall, Doral
function areaPage(a) {
  const popular = a.popular.map((n) => BY_NAME[n === "SAT prep" ? "SAT" : n]
    ? `<li><a href="/tutoring/${BY_NAME[n === "SAT prep" ? "SAT" : n]}/">${esc(n)}</a></li>` : `<li><span>${esc(n)}</span></li>`).join("");
  const body = `<p class="eyebrow">Online tutoring · ${esc(a.city)}, Florida</p>
<h1>Online tutoring in ${esc(a.city)}</h1>
<p class="lede">${esc(a.intro)}</p>
<div class="row"><a class="btn primary" href="/#book">Book now</a><a class="btn" href="/#find">Free 10-minute call</a></div>

<h2>Popular with ${esc(a.city)} students</h2>
<ul class="subjects">${popular}</ul>

<h2>Why families choose Thinkr</h2>
<ol class="covers">${REASONS.map(([b, t]) => `<li><strong>${esc(b)}</strong> ${esc(t)}</li>`).join("")}</ol>

<h2>How it works</h2>
<p>Book a tutor directly, or start with a free 10-minute call on Google Meet. Sessions are online and recorded with your consent, so your family can watch them afterward. One-on-one tutoring starts at $50 an hour.</p>
<div class="row"><a class="btn primary" href="/#book">Book now</a></div>

<h2>Other subjects</h2>
${subjectLinks("")}`;
  const jsonld = {
    "@context": "https://schema.org", "@type": "Service",
    name: `Online tutoring in ${a.city}, Florida`, serviceType: "Tutoring", provider: ORG,
    areaServed: { "@type": "City", name: `${a.city}, Florida` },
    availableChannel: { "@type": "ServiceChannel", serviceUrl: "https://thinkr.social/#book" },
    offers: { "@type": "Offer", priceCurrency: "USD", price: "50",
      priceSpecification: { "@type": "UnitPriceSpecification", price: "50", priceCurrency: "USD", unitText: "hour", description: "From $50 an hour" } },
  };
  return page({ title: a.title, description: a.description, path: `/tutoring/${a.slug}/`, body, jsonld });
}


const prices = `<div class="prices">
  <div><strong>$50</strong><span>an hour with a high school tutor</span></div>
  <div><strong>$65</strong><span>an hour with a college tutor</span></div>
  <div><strong>$75</strong><span>an hour with a graduate tutor</span></div>
</div>
<p class="muted">Plus a $5 Thinkr fee per session. Packages of 5, 10 or 20 sessions pay the fee once, and after 10 paid hours the fee drops off sessions of an hour or longer. Stuck on homework due tomorrow? 30 minutes of homework help is $30 plus a $3 fee. <a href="/#pricing">See all prices</a>.</p>`;

function subjectPage(s) {
  const description = `${s.name} tutoring online with high school and college students who recently took the course and earned a top grade in it. Based in Miami. From $50 an hour, optional free 10-minute call.`;
  const body = `<p class="eyebrow">Online tutoring · Based in Miami</p>
<h1>${esc(s.name)} tutoring</h1>
<p class="lede">${esc(s.lede)}</p>
<div class="row"><a class="btn primary" href="/#book">Book now</a><a class="btn" href="/#find">Free 10-minute call</a></div>

<h2>What sessions can cover</h2>
<p>${esc(s.intro)}</p>
<ul class="covers">${s.covers.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>

<h2>Who you'll work with</h2>
<p>Thinkr tutors are high school, college and graduate students who recently took the course they teach and earned a top grade in it. Before anyone tutors, we check their grades against a report card or score report, and they're approved only for the courses they've proven.</p>

<h2>How it works</h2>
<div class="card"><ol style="margin:0;padding-left:1.2em">
  <li>Book online. Pick a tutor yourself, or start with an optional free 10-minute call and we'll choose one together.</li>
  <li>Pay for the session before it starts, with a secure link.</li>
  <li>Meet your tutor on Google Meet. Sessions are online, so you can book from Miami or anywhere else.</li>
</ol></div>

<h2>Prices</h2>
${prices}

<h2>Questions</h2>
<details><summary>Do I have to live in Miami?</summary><p>No. Thinkr is based in Miami, but every session is online, so students anywhere can book.</p></details>
<details><summary>Can a student book without a parent?</summary><p>Yes, students can book for themselves. If you're under 18, we ask for a parent or guardian's name, email and phone when you book.</p></details>
<details><summary>What grades do you tutor?</summary><p>5th grade through college.</p></details>

<h2>Other subjects</h2>
${subjectLinks(s.slug)}
<p class="muted">Don't see your course? <a href="/#book">Book anyway</a> and tell us the class. We'll look for a tutor who earned a top grade in it.</p>`;
  const jsonld = {
    "@context": "https://schema.org", "@type": "Service",
    name: `Online ${s.name} tutoring in Miami`, serviceType: "Tutoring",
    provider: { "@type": "EducationalOrganization", name: "Thinkr", url: "https://thinkr.social/" },
    areaServed: { "@type": "AdministrativeArea", name: "Miami-Dade County, Florida" },
    availableChannel: { "@type": "ServiceChannel", serviceUrl: "https://thinkr.social/#book" },
    offers: { "@type": "Offer", priceCurrency: "USD", price: "50",
      priceSpecification: { "@type": "UnitPriceSpecification", price: "50", priceCurrency: "USD", unitText: "hour", description: "From $50 an hour" } },
  };
  return page({ title: `${s.title} | Thinkr`, description, path: `/tutoring/${s.slug}/`, body, jsonld });
}

function indexPage() {
  const body = `<p class="eyebrow">Online tutoring · Based in Miami</p>
<h1>Tutoring by subject</h1>
<p class="lede">Every Thinkr tutor is a high school, college or graduate student who recently took the course they teach and earned a top grade in it.</p>
${subjectLinks("")}
<h2>Tutoring near you</h2>
<ul class="subjects">${AREAS.map((a) => `<li><a href="/tutoring/${a.slug}/">${esc(a.city)}</a></li>`).join("")}</ul>
<h2>Prices</h2>
${prices}
<div class="row" style="margin-top:22px"><a class="btn primary" href="/#book">Book now</a><a class="btn" href="/study-guides/">Study guides</a></div>`;
  return page({ title: "Tutoring by Subject in Miami | Thinkr", description: "Online tutoring in SAT, Algebra, Geometry, Precalculus, AP Calculus, AP Statistics, Biology, Chemistry, APUSH, AP World, AP Lang and Spanish. Based in Miami.", path: "/tutoring/", body });
}

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "index.html"), indexPage());
for (const s of SUBJECTS) {
  fs.mkdirSync(path.join(OUT, s.slug), { recursive: true });
  fs.writeFileSync(path.join(OUT, s.slug, "index.html"), subjectPage(s));
}
for (const a of AREAS) {
  fs.mkdirSync(path.join(OUT, a.slug), { recursive: true });
  fs.writeFileSync(path.join(OUT, a.slug, "index.html"), areaPage(a));
}
fs.rmSync(GUIDE_OUT, { recursive: true, force: true });
for (const g of GUIDES) {
  fs.mkdirSync(path.join(GUIDE_OUT, g.slug), { recursive: true });
  fs.writeFileSync(path.join(GUIDE_OUT, g.slug, "index.html"), guidePage(g));
}
console.log("built", SUBJECTS.length + 1 + AREAS.length + GUIDES.length, "pages");
