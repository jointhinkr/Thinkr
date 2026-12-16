// The Thinkr email look (Dec 16, 2026, Cami: every email to parents and customers gets "that same exact
// layout" as the approval emails: soft blue background, white card, gold star, blue headline, banner logo).
// Also the formal greeting: parents are greeted as Mr., Mrs., Ms., Miss, Mx., Dr. or Prof. and their last name
// (Dec 16, Cami: "Add them now"). Thinkr never guesses
// a title from a name: it comes from the booking form. With no title, the parent's full name is used.
// A student who booked for themselves is greeted by first name.

const BANNER = "https://thinkr.social/email/thinkr-banner.png";
const BLUE = "#2b3fd6", INK = "#1c1f3a", SOFT = "#4a4f6e";
const TITLES = ["Mr.", "Mrs.", "Ms.", "Miss", "Mx.", "Dr.", "Prof."];

const esc = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const tidy = (v, n = 120) => String(v || "").replace(/[<>&"\r\n]/g, "").replace(/\s+/g, " ").trim().slice(0, n);

// "Mr", "mrs.", "MX", "miss" -> "Mr." / "Mrs." / "Mx." / "Miss"; anything else -> "".
function cleanTitle(t) {
  const k = String(t || "").trim().toLowerCase().replace(/\.$/, "");
  return ({ mr: "Mr.", mrs: "Mrs.", ms: "Ms.", miss: "Miss", mx: "Mx.", dr: "Dr.", prof: "Prof." })[k] || "";
}

// Last name, keeping particles: "Laura de la Nuez" -> "de la Nuez", "Ana Gomez-Peralta" -> "Gomez-Peralta".
const PARTICLES = new Set(["de", "del", "della", "di", "da", "dos", "das", "du", "la", "las", "los", "le", "van", "von", "der", "den", "st.", "st", "y", "e", "bin", "al"]);
function lastName(full) {
  const w = tidy(full).split(" ").filter(Boolean);
  if (w.length < 2) return "";
  let i = w.length - 1;
  while (i > 1 && PARTICLES.has(w[i - 1].toLowerCase())) i--;
  return w.slice(i).join(" ");
}
const firstWord = (full) => tidy(full, 40).split(" ")[0] || "";

// The greeting name for an adult: "Ms. de la Nuez", or "Laura de la Nuez" with no title, or "Laura".
function formalName(title, full) {
  const t = cleanTitle(title), last = lastName(full);
  if (t && last) return `${t} ${last}`;
  return tidy(full, 80);
}

// The first line of a family email. c: a session_request_contacts row or form data
// (parent_name, parent_title, booker_role). A student who booked for themselves gets "Hi Sofia,".
function familyHello(c) {
  c = c || {};
  if (String(c.booker_role || "").toLowerCase() === "student") {
    const f = firstWord(c.parent_name || c.student_first_name);
    return f ? `Hi ${f},` : "Hi,";
  }
  const n = formalName(c.parent_title, c.parent_name);
  return n ? `Dear ${n},` : "Hello,";
}
// A parent or guardian named on a student's booking or a tutor application.
function guardianHello(title, name) {
  const n = formalName(title, name);
  return n ? `Dear ${n},` : "Hello,";
}

// Wraps the body in the Thinkr layout. inner is HTML already escaped by the caller.
function frame({ title, subtitle, inner }) {
  return `<table width="100%" cellpadding="0" cellspacing="0" bgcolor="#f2f4fd" style="background-color:#f2f4fd"><tr><td style="padding:24px 12px;font-family:Helvetica,Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:600px;margin:0 auto;background-color:#ffffff;border-radius:16px">
<tr><td style="padding:36px 32px 8px 32px;text-align:center">
<p style="margin:0;font-size:30px;color:#f5c518">&#10022;</p>
${title ? `<h1 style="margin:6px 0 8px 0;font-size:30px;line-height:1.2;color:${BLUE};font-weight:800">${esc(title)}</h1>` : ""}
${subtitle ? `<p style="margin:0;font-size:18px;line-height:1.4;color:${INK};font-weight:600">${esc(subtitle)}</p>` : ""}
</td></tr>
<tr><td style="padding:24px 32px 0 32px;font-size:16px;line-height:1.6;color:${INK}">
${inner}
</td></tr>
<tr><td style="padding:0"><img src="${BANNER}" alt="thinkr" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;border-radius:0 0 16px 16px"></td></tr>
</table>
<p style="text-align:center;margin:14px 0 0 0;font-size:12px;color:#8a8fae"><a href="https://thinkr.social" style="color:#8a8fae">thinkr.social</a></p>
</td></tr></table>`;
}

// Pieces for the inner part, so every email reads the same.
const p = (html, last) => `<p style="margin:0 0 ${last ? 20 : 14}px 0">${html}</p>`;
const label = (t) => `<p style="margin:0 0 6px 0;font-size:13px;letter-spacing:1px;text-transform:uppercase;color:${BLUE};font-weight:700">${esc(t)}</p>`;
// rows: [[key, value], ...], values plain text.
function box(heading, rows, extraHtml = "") {
  if (!rows.length && !extraHtml) return "";
  return `<table width="100%" cellpadding="0" cellspacing="0" bgcolor="#eef0fc" style="background-color:#eef0fc;border-radius:12px;margin:0 0 20px 0">
<tr><td style="padding:20px 22px;font-size:16px;line-height:1.7;color:${INK}">
${heading ? label(heading) : ""}${rows.map(([k, v]) => `<p style="margin:0"><b>${esc(k)}:</b> ${esc(v)}</p>`).join("")}${extraHtml}
</td></tr></table>`;
}
function button(text, url) {
  if (!url) return "";
  return `<table cellpadding="0" cellspacing="0" style="margin:0 0 20px 0"><tr><td bgcolor="${BLUE}" style="background-color:${BLUE};border-radius:999px"><a href="${esc(url)}" style="display:inline-block;padding:12px 24px;color:#ffffff;text-decoration:none;font-weight:700;font-size:16px">${esc(text)}</a></td></tr></table>`;
}
const signoff = (from = "The Thinkr team") =>
  `<p style="margin:0 0 4px 0">Thank you,</p><p style="margin:0 0 28px 0;font-weight:700">${esc(from)}</p>`;
const small = (html) => `<p style="margin:0 0 20px 0;font-size:14px;line-height:1.5;color:${SOFT}">${html}</p>`;

module.exports = { frame, p, label, box, button, signoff, small, esc, familyHello, guardianHello, formalName, lastName, cleanTitle, TITLES, BLUE };
