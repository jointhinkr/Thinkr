// Reads a Google Meet transcript for one session, for the tutor feedback email (Dec 5, 2026).
//
// Off until all of these are true:
//  - the Meet links come from Thinkr's Google Workspace account (Business Standard or higher), with
//    transcripts turned on for the meeting,
//  - Netlify has GOOGLE_SERVICE_ACCOUNT_JSON (a Google Cloud service account key with domain-wide
//    delegation for the scope below) and GOOGLE_MEET_USER (the Workspace email that owns the meetings).
// If anything is missing or fails, it returns null and the email falls back to notes and ratings.
//
// Nothing is stored. Speaker names are replaced with "Tutor" and "Student" before anything goes to the AI.

const crypto = require("crypto");

const SCOPE = "https://www.googleapis.com/auth/meetings.space.readonly";
const API = "https://meet.googleapis.com/v2/";
const CODE_RE = /meet\.google\.com\/([a-z]{3}-[a-z]{4}-[a-z]{3})(?:[/?#]|$)/i;

function meetingCode(link) {
  const m = CODE_RE.exec(String(link || ""));
  return m ? m[1].toLowerCase() : "";
}

function b64url(s) {
  return Buffer.from(s).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function accessToken(env, fetchFn) {
  let sa;
  try { sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON || ""); } catch { return ""; }
  if (!sa || !sa.client_email || !sa.private_key || !env.GOOGLE_MEET_USER) return "";
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: sa.client_email, sub: env.GOOGLE_MEET_USER, scope: SCOPE,
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const sig = crypto.createSign("RSA-SHA256").update(head + "." + body).sign(sa.private_key, "base64")
    .replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  const res = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + head + "." + body + "." + sig,
  });
  if (!res.ok) return "";
  const j = await res.json();
  return j.access_token || "";
}

async function getAll(path, key, token, fetchFn, maxPages) {
  const out = [];
  let page = "";
  for (let i = 0; i < (maxPages || 10); i++) {
    const sep = path.includes("?") ? "&" : "?";
    const res = await fetchFn(API + path + (page ? sep + "pageToken=" + encodeURIComponent(page) : ""), { headers: { Authorization: "Bearer " + token } });
    if (!res.ok) throw new Error("Meet API " + res.status);
    const j = await res.json();
    out.push(...(j[key] || []));
    if (!j.nextPageToken) break;
    page = j.nextPageToken;
  }
  return out;
}

function displayName(p) {
  return String((p.signedinUser && p.signedinUser.displayName) || (p.anonymousUser && p.anonymousUser.displayName) ||
    (p.phoneUser && p.phoneUser.displayName) || "").trim();
}

const secs = (e) => Math.max(0, (Date.parse(e.endTime) - Date.parse(e.startTime)) / 1000 || 0);

// Turns transcript entries into talk-time numbers and a short, name-free transcript.
function summarize(entries, participants, tutorFirst) {
  const names = new Map(participants.map((p) => [p.name, displayName(p)]));
  const first = String(tutorFirst || "").trim().toLowerCase();
  const roles = new Map();
  let students = 0;
  for (const p of participants) {
    const n = (names.get(p.name) || "").toLowerCase();
    if (first && n && n.split(/\s+/)[0] === first && ![...roles.values()].includes("Tutor")) roles.set(p.name, "Tutor");
  }
  for (const e of entries) {
    if (!roles.has(e.participant)) roles.set(e.participant, ++students === 1 ? "Student" : "Student " + students);
  }
  const talk = {}, questions = {};
  let total = 0;
  const lines = [];
  for (const e of entries) {
    const who = roles.get(e.participant) || "Student";
    const s = secs(e);
    talk[who] = (talk[who] || 0) + s;
    total += s;
    const text = String(e.text || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    questions[who] = (questions[who] || 0) + (text.match(/\?/g) || []).length;
    lines.push(who + ": " + text);
  }
  const tutorKnown = [...roles.values()].includes("Tutor");
  const tutorShare = tutorKnown && total > 0 ? Math.round((100 * (talk.Tutor || 0)) / total) : null;
  let transcript = lines.join("\n");
  if (transcript.length > 40000) transcript = transcript.slice(0, 20000) + "\n[...]\n" + transcript.slice(-20000);
  return {
    minutes_talking: Math.round(total / 60),
    tutor_share: tutorShare,
    student_share: tutorShare == null ? null : 100 - tutorShare,
    tutor_questions: tutorKnown ? questions.Tutor || 0 : null,
    student_questions: Object.entries(questions).filter(([k]) => k !== "Tutor").reduce((a, [, v]) => a + v, 0),
    transcript,
  };
}

// Returns a summary or null. sessionAt is the ISO start time, so the right meeting is picked when a link is reused.
async function sessionTranscript({ link, sessionAt, tutorFirst, env, fetchFn }) {
  env = env || process.env;
  fetchFn = fetchFn || fetch;
  const code = meetingCode(link);
  if (!code || !env.GOOGLE_SERVICE_ACCOUNT_JSON || !env.GOOGLE_MEET_USER) return null;
  try {
    const token = await accessToken(env, fetchFn);
    if (!token) return null;
    const recs = await getAll("conferenceRecords?filter=" + encodeURIComponent(`space.meeting_code = "${code}"`), "conferenceRecords", token, fetchFn, 3);
    const at = Date.parse(sessionAt);
    const rec = recs
      .filter((r) => Math.abs(Date.parse(r.startTime) - at) < 3 * 3600 * 1000)
      .sort((a, b) => Math.abs(Date.parse(a.startTime) - at) - Math.abs(Date.parse(b.startTime) - at))[0];
    if (!rec) return null;
    const ts = (await getAll(rec.name + "/transcripts", "transcripts", token, fetchFn, 2)).filter((t) => t.state !== "STARTED");
    if (!ts.length) return null;
    const entries = [];
    for (const t of ts) entries.push(...(await getAll(t.name + "/entries?pageSize=100", "transcriptEntries", token, fetchFn, 30)));
    if (!entries.length) return null;
    const participants = await getAll(rec.name + "/participants?pageSize=100", "participants", token, fetchFn, 2);
    entries.sort((a, b) => Date.parse(a.startTime) - Date.parse(b.startTime));
    return summarize(entries, participants, tutorFirst);
  } catch (e) {
    console.log("meet transcript skipped", e && e.message);
    return null;
  }
}

module.exports = { sessionTranscript, meetingCode, summarize };
