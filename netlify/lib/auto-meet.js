// Automatic Google Meet links (Dec 14, 2026).
//
// For each paid session in the next 7 days that has no Meet link, Thinkr makes a Meet space owned by
// GOOGLE_MEET_USER (the thinkr.social account), set so that:
//  - anyone with the link can join without being let in (access OPEN),
//  - the meeting records and transcribes itself once someone allowed to record joins,
//  - that session's tutor is a co-host (added by the email on their tutor portal account).
// The link is saved on the session, so the family page, reminders and emails all use it.
//
// Off until Netlify has GOOGLE_SERVICE_ACCOUNT_JSON (service account with domain-wide delegation for
// the two scopes below) and GOOGLE_MEET_USER. If the tutor can't be added as co-host, the Meet is still
// saved and the run reports it.

const crypto = require("crypto");

const SCOPES = "https://www.googleapis.com/auth/meetings.space.created https://www.googleapis.com/auth/meetings.space.settings";
const API = "https://meet.googleapis.com/v2/";
const LINK_RE = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

const b64url = (s) => Buffer.from(s).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

function configured(env) {
  try {
    const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON || "");
    return !!(sa && sa.client_email && sa.private_key && env.GOOGLE_MEET_USER);
  } catch { return false; }
}

async function accessToken(env, fetchFn) {
  const sa = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON);
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const body = b64url(JSON.stringify({ iss: sa.client_email, sub: env.GOOGLE_MEET_USER, scope: SCOPES,
    aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const sig = crypto.createSign("RSA-SHA256").update(head + "." + body).sign(sa.private_key, "base64")
    .replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  const res = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=" + encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer") + "&assertion=" + head + "." + body + "." + sig,
  });
  if (!res.ok) throw new Error("Google sign-in failed (" + res.status + ")");
  const j = await res.json();
  if (!j.access_token) throw new Error("Google sign-in gave no token");
  return j.access_token;
}

const SPACE_CONFIG = {
  config: {
    accessType: "OPEN",
    entryPointAccess: "ALL",
    artifactConfig: {
      recordingConfig: { autoRecordingGeneration: "ON" },
      transcriptionConfig: { autoTranscriptionGeneration: "ON" },
    },
  },
};

async function makeSpace(token, tutorEmail, fetchFn) {
  const res = await fetchFn(API + "spaces", {
    method: "POST",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(SPACE_CONFIG),
  });
  if (!res.ok) throw new Error("Meet space not made (" + res.status + ")");
  const space = await res.json();
  const link = String(space.meetingUri || "");
  if (!LINK_RE.test(link) || !/^spaces\/[A-Za-z0-9_-]+$/.test(String(space.name || ""))) throw new Error("Meet gave an unexpected link");
  let cohost = false;
  if (EMAIL_RE.test(String(tutorEmail || ""))) {
    const m = await fetchFn(API + space.name + "/members", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ email: String(tutorEmail).trim(), role: "COHOST" }),
    });
    cohost = m.ok;
  }
  return { link, cohost };
}

// rpc(name, args) -> parsed JSON from Supabase as service role.
async function runAutoMeet(env, rpc, fetchFn, max = 3) {
  if (!configured(env)) return { off: true, made: 0 };
  const due = (await rpc("auto_meet_due", {})) || [];
  if (!Array.isArray(due) || !due.length) return { made: 0 };
  const token = await accessToken(env, fetchFn);
  const out = { made: 0, noCohost: 0, errors: 0 };
  for (const s of due.slice(0, max)) {
    try {
      const { link, cohost } = await makeSpace(token, s.tutor_email, fetchFn);
      const saved = await rpc("auto_meet_save", { p_request_id: s.request_id, p_session_no: s.session_no, p_link: link });
      if (saved === true) { out.made++; if (!cohost) out.noCohost++; }
    } catch (e) {
      out.errors++;
      console.error("auto-meet", s.request_id, s.session_no, e.message);
    }
  }
  return out;
}

module.exports = { runAutoMeet, configured, SPACE_CONFIG };
