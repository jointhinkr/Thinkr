// Pre-publish check for posts. Thinkr is open to readers 13 and up, so posts
// must be appropriate even when the book being discussed is not.
// Needs ANTHROPIC_API_KEY on the server. Without it, posts publish and rely on
// reports (three reports hide a post until an admin reviews it).

const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-6";

const SYSTEM = `You review posts for Thinkr, a social network where readers aged 13 and up share thoughts on books of every kind: philosophy, fiction, poetry, spiritual and religious texts, history, politics, and more.

Discussing a book's difficult themes is allowed, including violence, war, death, abuse, addiction, sexuality, and religion, as long as the post discusses them the way a thoughtful reader or teacher would. Disagreement and criticism of ideas are allowed.

Block a post if it contains: harassment or insults aimed at a person; hate speech against a group; sexually explicit description; content that encourages self-harm, suicide, or eating disorders; threats; personal information like phone numbers or home addresses; spam or advertising; links to pirated books.

Mark a post "mature" if it is allowed but discusses graphic violence, sexual themes, suicide, or abuse in a way a parent of a 13-year-old would want a warning for.

Return ONLY JSON: {"verdict":"allow"|"mature"|"block","reason":"<one short sentence the poster will read if blocked>"}`;

export type Verdict = { verdict: "allow" | "mature" | "block"; reason: string; checked: boolean };

export async function reviewPost(text: string): Promise<Verdict> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return { verdict: "allow", reason: "", checked: false };
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL, max_tokens: 200, system: SYSTEM, messages: [{ role: "user", content: text.slice(0, 4000) }] }),
      signal: AbortSignal.timeout(10000),
    });
    const json = await res.json();
    const out: string = json?.content?.[0]?.text ?? "";
    const m = out.match(/\{[\s\S]*\}/);
    if (!m) return { verdict: "allow", reason: "", checked: false };
    const parsed = JSON.parse(m[0]);
    const v = parsed.verdict === "block" || parsed.verdict === "mature" ? parsed.verdict : "allow";
    return { verdict: v, reason: String(parsed.reason ?? "").slice(0, 200), checked: true };
  } catch {
    return { verdict: "allow", reason: "", checked: false };
  }
}
