// Reads a Made by Thinkr PDF into plain text for Thinky (Dec 29, 2026). No AI is used: these are the guide's own words, with exponents
// written as x^{2} and subscripts as a_{n}, cut into pieces of about a paragraph or two under the heading they came from.
const MAX_PIECE = 1100;

// One page's text items, in reading order, to lines of {size, bold, text}.
function lines(items) {
  const out = []; let cur = null;
  for (const i of items) {
    const size = Math.round(Math.hypot(i.transform[2], i.transform[3]) * 10) / 10 || 10, x = i.transform[4], y = i.transform[5], s = i.str;
    if (!s) continue;
    if (cur) {
      const dy = y - cur.y, small = size < cur.size * 0.9, near = x >= cur.x - 2 && x - cur.x < 5;
      if (small && near && Math.abs(dy) > 1 && Math.abs(dy) < cur.size * 0.75) { // a small raised or lowered bit on the same line
        const k = dy > 0 ? "^" : "_";
        if (cur.script === k) cur.text = cur.text.replace(/\}$/, "") + s + "}"; else cur.text += k + "{" + s + "}";
        cur.script = k; cur.x = x + i.width; continue;
      }
      if (Math.abs(dy) < 1.5 && x >= cur.x - 3) {
        const gap = s.trim() ? x - cur.x : i.width;
        if (gap > 14 && cur.text.trim() && !/([•!]|\| |^\d+[.)])\s*$/.test(cur.text)) cur.text += " | "; // the next box in a table
        cur.text += s; cur.x = x + i.width; cur.script = ""; if (!small) cur.size = Math.max(cur.size, size); continue;
      }
    }
    if (!s.trim()) continue;
    cur = { size, y, x: x + i.width, text: s, script: "" }; out.push(cur);
  }
  for (const l of out) l.text = l.text.replace(/([\^_])\{(\s*)([^}]*?)(\s*)\}/g, (m, k, a, b, c) => (b ? `${k}{${b}}` : "") + (c || a ? " " : "")).replace(/[ \u00a0]+/g, " ").replace(/\u0000/g, "").replace(/( \|)+$/, "").trim();
  return out.filter((l) => l.text && !/ · Made by Thinkr · thinkr\.social|^Made by Thinkr( \| thinkr\.social.*)?$|^thinkr\b.* · |^[A-Z0-9 ]+ · STUDY GUIDE$|^MADE BY THINKR|^Learn from someone who just aced it/.test(l.text));
}

// Lines to pieces: {heading, body, answers}. Big text is a heading. Flashcards become "Q: front A: back".
function pieces(pages) {
  const all = pages.flat(), sizes = {};
  for (const l of all) sizes[l.size] = (sizes[l.size] || 0) + l.text.length;
  const body = Number((Object.entries(sizes).sort((a, b) => b[1] - a[1])[0] || [10.5])[0]);
  const out = []; let part = "", sub = "", buf = "", card = "", side = "";
  const flush = () => { const t = buf.trim(); if (t.length > 15) out.push({ heading: [part, sub].filter(Boolean).join(": ").slice(0, 160), body: t, answers: /answer|solutions?\b/i.test(part) }); buf = ""; };
  const put = (t) => {
    if (buf.length + t.length > MAX_PIECE) { // break before a new question, bullet or step, so a question keeps its choices
      const at = Math.max(...[...buf.matchAll(/\n(?=(\d+[.)]|•|Q: ) ?)/g)].map((m) => m.index), -1);
      const rest = at > MAX_PIECE * 0.4 ? buf.slice(at + 1) : ""; if (rest) buf = buf.slice(0, at);
      flush(); buf = rest;
    }
    buf += t + "\n";
  };
  const endCard = () => { if (card) put(card.replace(/\s+/g, " ").trim()); card = ""; side = ""; };
  let first = true;
  for (const l of all) {
    if (/^CARD \d+( \| CARD \d+)?$/.test(l.text)) { endCard(); side = "front"; continue; }
    if (side === "front" && l.text === "ANSWER") { card = "Q: " + card.trim() + " A: "; side = "back"; continue; }
    if (side) { if (l.size > body * 1.6) { endCard(); } else { card += " " + l.text; continue; } }
    if (l.size >= body * 1.1 && !/[a-z]{2}/i.test(l.text)) { if (/[a-z]/i.test(l.text)) put(l.text); continue; } // page numbers and big digits aren't headings
    if (l.size >= body * 1.35 && l.text.length < 120) { if (first) { first = false; continue; } flush(); if (/^[A-H]\. /.test(l.text)) sub = l.text; else { part = l.text; sub = ""; } continue; }
    if (l.size >= body * 1.1 && l.text.length < 76 && !/[=→]|[.?:!,]$|^[a-z(]/.test(l.text)
      && (!/^Practice/.test(part) || /^(part |[A-H]\. )|multiple choice|response|answer|challenge|warm|core|problems/i.test(l.text) && !/^\d/.test(l.text))) { flush(); sub = l.text.replace(/ \| \^?\{?Problems .*$/, ""); continue; }
    if (/^Cut along the dashed lines|^Name (\| )?Date/.test(l.text)) continue;
    put(l.text);
  }
  endCard(); flush();
  return out;
}

async function readPdf(bytes) {
  const { getDocumentProxy } = await import("unpdf");
  const doc = await getDocumentProxy(new Uint8Array(bytes)), pages = [];
  try { for (let n = 1; n <= Math.min(doc.numPages, 60); n++) { const p = await doc.getPage(n); pages.push(lines((await p.getTextContent()).items)); } } finally { if (doc.destroy) await doc.destroy().catch(() => {}); }
  return pieces(pages);
}

module.exports = { readPdf, lines, pieces };
