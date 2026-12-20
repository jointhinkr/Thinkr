// Checks one Arena content file for shape problems: node arena-content/check.mjs ap-calculus-bc.json
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const f = process.argv[2]; if (!f) { console.error("Give a file name."); process.exit(2); }
const d = JSON.parse(readFileSync(f.includes("/") ? f : join(here, f), "utf8"));
const bad = []; const say = m => bad.push(m);
if (!d.class || !d.slug) say("missing class or slug");
const L = d.thinkrillion || []; if (L.length < 3) say(`thinkrillion: ${L.length} ladders, need 3`);
const seenQ = new Set();
L.forEach((l, li) => {
  if ((l.questions || []).length !== 15) say(`ladder ${li + 1}: ${(l.questions || []).length} questions, need 15`);
  (l.questions || []).forEach((q, qi) => {
    const at = `ladder ${li + 1} rung ${qi + 1}`;
    if (q.rung !== qi + 1) say(`${at}: rung number is ${q.rung}`);
    if (!Array.isArray(q.options) || q.options.length !== 4) say(`${at}: needs 4 options`);
    else if (new Set(q.options.map(o => String(o).trim().toLowerCase())).size !== 4) say(`${at}: repeated option`);
    if (!(q.answer >= 0 && q.answer <= 3) || !Number.isInteger(q.answer)) say(`${at}: answer must be 0 to 3`);
    ["q", "why", "hint", "unit", "source"].forEach(k => { if (!q[k] || !String(q[k]).trim()) say(`${at}: missing ${k}`); });
    if ((q.q || "").length > 200) say(`${at}: question too long`);
    (q.options || []).forEach((o, oi) => { if (String(o).length > 80) say(`${at}: option ${oi + 1} too long`); });
    if ((q.why || "").length > 220) say(`${at}: why too long`);
    const k = String(q.q).toLowerCase().replace(/\s+/g, " "); if (seenQ.has(k)) say(`${at}: duplicate question`); seenQ.add(k);
  });
  const ans = (l.questions || []).map(q => q.answer); const c = [0, 1, 2, 3].map(i => ans.filter(a => a === i).length);
  if (Math.max(...c) > 7) say(`ladder ${li + 1}: correct answer is in the same slot too often (${c.join("/")})`);
});
const T = d.terminal || []; if (T.length < 14) say(`terminal: ${T.length} words, need 14`);
const seenW = new Set();
T.forEach((w, i) => {
  const W = String(w.word || ""); if (!/^[A-Z]{4,10}$/.test(W)) say(`terminal ${i + 1}: "${W}" must be 4 to 10 capital letters`);
  if (seenW.has(W)) say(`terminal ${i + 1}: duplicate ${W}`); seenW.add(W);
  if (!w.clue) say(`terminal ${i + 1}: missing clue`); else if (w.clue.toUpperCase().includes(W)) say(`terminal ${i + 1}: clue gives away the word`);
});
const P = d.links || []; if (P.length < 7) say(`links: ${P.length} puzzles, need 7`);
P.forEach((p, i) => {
  const g = p.groups || []; if (g.length !== 4) say(`links ${i + 1}: needs 4 groups`);
  const all = g.flatMap(x => x.words || []); if (all.length !== 16) say(`links ${i + 1}: needs 16 words`);
  if (new Set(all.map(w => w.toUpperCase())).size !== all.length) say(`links ${i + 1}: repeated word`);
  all.forEach(w => { if (w.length > 14) say(`links ${i + 1}: "${w}" longer than 14`); });
  g.forEach((x, gi) => { if (!x.name || !x.why) say(`links ${i + 1} group ${gi + 1}: missing name or why`); });
});
const txt = JSON.stringify(d); if (/wordle|connections/i.test(txt)) say("uses the word Wordle or Connections");
if (bad.length) { console.log(`${f}: ${bad.length} problem(s)`); bad.forEach(b => console.log(" - " + b)); process.exit(1); }
console.log(`${f}: OK (${L.length} ladders, ${T.length} Terminal words, ${P.length} Think Links puzzles)`);
