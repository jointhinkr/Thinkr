// Builds the subject pages in tutoring-site/tutoring/ from netlify/lib/subjects.js. Run: node tools/seo-pages.js
// Netlify serves the files as they are (there is no build step), so run this and commit after any change to the list.
const fs = require("fs"), path = require("path");
const { page, esc, subjectLinks, SUBJECTS } = require("../netlify/lib/seo-page");
const OUT = path.join(__dirname, "..", "tutoring-site", "tutoring");

const prices = `<div class="prices">
  <div><strong>$50</strong><span>an hour with a high school tutor</span></div>
  <div><strong>$65</strong><span>an hour with a college tutor</span></div>
  <div><strong>$75</strong><span>an hour with a graduate tutor</span></div>
</div>
<p class="muted">Plus a $5 Thinkr fee per session. Packages of 5, 10 or 20 sessions pay the fee once, and after 10 paid hours the fee drops off sessions of an hour or longer. Stuck on homework due tomorrow? 30 minutes of homework help is $25 plus a $5 fee. <a href="/#pricing">See all prices</a>.</p>`;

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
console.log("built", SUBJECTS.length + 1, "pages");
