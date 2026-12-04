// "Write it for me" on the tutor application. Drafts a one-line headline and a short bio
// from the applicant's own answers, using Claude Haiku 5.5.
//
// Setup (once): in Netlify, add the environment variable ANTHROPIC_API_KEY.
// Until it is set, or whenever a call fails or the daily limits are reached, this returns
// { ok: false } and the page writes its own template draft instead, so the button always works.
//
// Limits (per day, kept in Supabase by the bio_writer_take function):
//   5 drafts per applicant email, 15 per IP address, 400 for the whole site.
// Needs SUPABASE_SERVICE_ROLE_KEY (already set for the Stripe webhook). Without it, no AI drafts.

const Anthropic = require("@anthropic-ai/sdk");

const SUPABASE_URL = "https://annjjvxxpfkxqzznwlcv.supabase.co";
const MODEL = "claude-haiku-5-5";
const ORIGINS = ["https://thinkr.social", "https://www.thinkr.social", "https://cozy-faloodeh-d968df.netlify.app"];
const HEAD_MAX = 70;
const BIO_MAX = 600;

const SYSTEM = `You draft profile text for a student tutor applying to Thinkr, a tutoring network where students tutor younger students in classes they recently took.

Write in the tutor's own first-person voice, plainly, the way a smart, friendly student would write it for parents and students to read.

Rules:
- Use only facts from the applicant's answers. Never invent awards, years of experience, schools, numbers, students helped or results.
- Headline: one line, at most 70 characters, no period at the end. For example "Junior with a 5 in AP Calculus BC".
- Bio: 3 to 5 short sentences, at most 550 characters. Say who they are and what they tutor, mention their strongest grades or scores, say briefly how they teach, and say what a first session looks like.
- No dashes of any kind, no emoji, no exclamation marks, no hashtags.
- No slang, no hype words (passionate, journey, unlock, empower, elevate, dive, thrive), and never the pattern "it's not X, it's Y".
- Do not mention AI, Thinkr's prices or contact details.
- If a note asks for a different style than the last draft, change the wording and structure, keeping every fact true.`;

const FORMAT = {
  type: "json_schema",
  schema: {
    type: "object",
    properties: {
      headline: { type: "string" },
      bio: { type: "string" },
    },
    required: ["headline", "bio"],
    additionalProperties: false,
  },
};

function str(v, max) {
  return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

// Keep the request small and only what the draft needs. No name, email, phone or school
// goes to the model: the bio doesn't need them.
function cleanInput(b) {
  const classes = (Array.isArray(b.classes) ? b.classes : [])
    .slice(0, 10)
    .map((c) => ({ name: str(c && c.name, 80), grade: str(c && c.grade, 12) }))
    .filter((c) => c.name && c.grade);
  return {
    level: str(b.level, 40),
    year: str(b.year, 40),
    classes,
    languages: str(b.languages, 80),
    experience: str(b.experience, 400),
    version: Math.max(0, Math.min(20, parseInt(b.version, 10) || 0)),
  };
}

function prompt(a) {
  const lines = [
    `I am a: ${a.level || "student"}${a.year ? `, ${a.year}` : ""}`,
    "Classes I took and my grade or score in each:",
    ...a.classes.map((c) => `- ${c.name}: ${c.grade}`),
  ];
  if (a.languages) lines.push(`Languages I can tutor in: ${a.languages}`);
  if (a.experience) lines.push(`My tutoring experience, in my words: ${a.experience}`);
  if (a.version > 0) lines.push(`Note: this is draft number ${a.version + 1}. Write a noticeably different version from a typical first draft.`);
  return lines.join("\n");
}

// The model is told the rules; this makes sure the page never gets text that breaks them.
function tidy(s, max) {
  let t = String(s || "")
    .replace(/\s*[‒-―−]\s*/g, ", ")
    .replace(/\s+-\s+/g, ", ")
    .replace(/!/g, ".")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length > max) {
    const cut = t.slice(0, max);
    const end = cut.lastIndexOf(". ");
    t = end > max * 0.5 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "");
  }
  return t;
}

async function takeQuota(email, ip) {
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service) return false;
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/bio_writer_take`, {
      method: "POST",
      headers: { apikey: service, Authorization: `Bearer ${service}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_email: email, p_ip: ip }),
    });
    if (!r.ok) return false;
    return (await r.json()) === true;
  } catch {
    return false;
  }
}

function reply(status, body) {
  return { statusCode: status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }, body: JSON.stringify(body) };
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") return reply(405, { ok: false });
  const origin = (event.headers && (event.headers.origin || event.headers.Origin)) || "";
  if (origin && !ORIGINS.includes(origin)) return reply(403, { ok: false });
  if (!process.env.ANTHROPIC_API_KEY) return reply(200, { ok: false, reason: "off" });
  if ((event.body || "").length > 6000) return reply(413, { ok: false });

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return reply(400, { ok: false });
  }
  const a = cleanInput(body);
  const email = str(body.email, 120).toLowerCase();
  if (!a.classes.length || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return reply(200, { ok: false, reason: "input" });

  const ip = str((event.headers && (event.headers["x-nf-client-connection-ip"] || event.headers["x-forwarded-for"])) || "", 60).split(",")[0].trim();
  if (!(await takeQuota(email, ip))) return reply(200, { ok: false, reason: "limit" });

  try {
    const client = new Anthropic({ timeout: 8000, maxRetries: 0 });
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 1500,
      output_config: { effort: "low", format: FORMAT },
      system: SYSTEM,
      messages: [{ role: "user", content: prompt(a) }],
    });
    if (res.stop_reason !== "end_turn") return reply(200, { ok: false, reason: res.stop_reason });
    const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    const out = JSON.parse(text);
    const headline = tidy(out.headline, HEAD_MAX).replace(/\.$/, "");
    const bio = tidy(out.bio, BIO_MAX);
    if (!headline || bio.length < 40) return reply(200, { ok: false, reason: "short" });
    return reply(200, { ok: true, headline, bio });
  } catch (e) {
    console.log("bio-writer error", e && (e.status || e.name));
    return reply(200, { ok: false, reason: "error" });
  }
};

exports._test = { cleanInput, prompt, tidy };
