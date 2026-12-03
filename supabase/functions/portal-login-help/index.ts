// "Email me the link" on the portal sign-in page. Anyone can call it with an email.
// If that email belongs to an approved ambassador who doesn't have a login yet, it makes
// the login first. Then it asks Supabase to send its "set your password" email, which goes
// out through Resend. It always answers the same way, so it never tells anyone whether an
// email is on file.
// The link lasts LINK_MINUTES (Supabase: Sign In / Providers, Email OTP expiration, 3600 seconds).
// Just before sending, the exact expiry time in Eastern time goes into the user's metadata as
// link_expires, so the "Reset password" email template can print it, and it's cleared right after.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const LINK_MINUTES = 60;
// "10:43 PM ET on Wednesday, Dec 2". Rounded down to the minute so it's never later than the real expiry.
function expiryText(ms: number) {
  const d = new Date(Math.floor(ms / 60000) * 60000), tz = { timeZone: "America/New_York" };
  const time = d.toLocaleTimeString("en-US", { ...tz, hour: "numeric", minute: "2-digit" });
  const day = d.toLocaleDateString("en-US", { ...tz, weekday: "long", month: "short", day: "numeric" });
  return `${time} ET on ${day}`;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return json({ error: "Enter a valid email." }, 400);
  const forAmb = body.for === "ambassador";
  // Exact match only: escape the characters ilike treats as wildcards.
  const exact = email.replace(/[\\%_]/g, (c) => "\\" + c);
  const redirectTo = "https://thinkr.social/portal/" + (forAmb ? "?for=ambassador" : "");

  const url = Deno.env.get("SUPABASE_URL")!;
  const service = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  try {
    // An approved, active ambassador with no login yet gets one now. Tutors are set up by Thinkr.
    const { data: a } = await service.from("portal_ambassadors").select("id,user_id,active").ilike("email", exact).maybeSingle();
    if (a && a.active && !a.user_id) {
      const { data: tutor } = await service.from("portal_tutors").select("user_id").ilike("email", exact).maybeSingle();
      let userId = tutor?.user_id as string | undefined;
      if (!userId) {
        const pw = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
        const created = await service.auth.admin.createUser({ email, password: pw, email_confirm: true });
        if (!created.error) userId = created.data.user!.id;
        else {
          const { data: list } = await service.auth.admin.listUsers({ page: 1, perPage: 1000 });
          userId = list?.users.find((u) => (u.email ?? "").toLowerCase() === email)?.id;
        }
      }
      if (userId) await service.from("portal_ambassadors")
        .update({ user_id: userId, must_change_password: false, updated_at: new Date().toISOString() }).eq("id", a.id);
    }
    const { data: list } = await service.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const uid = list?.users.find((u) => (u.email ?? "").toLowerCase() === email)?.id;
    if (uid) await service.auth.admin.updateUserById(uid, { user_metadata: { link_expires: expiryText(Date.now() + LINK_MINUTES * 60000) } });
    try {
      const { error } = await service.auth.resetPasswordForEmail(email, { redirectTo });
      if (error) console.log("Reset email not sent:", error.message);
    } finally {
      if (uid) await service.auth.admin.updateUserById(uid, { user_metadata: { link_expires: null } });
    }
  } catch (err) {
    console.log("Login help failed:", (err as Error).message);
  }
  return json({ ok: true });
});
