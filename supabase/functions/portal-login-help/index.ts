// "Email me the link" on the portal sign-in page and on the Thinkr+ page. Anyone can call it with an email.
// Students and families (for: "family" from the portal, for: "vault" from the Thinkr+ page) can make their own
// account: if the email has no login yet, one is made. Under 13, the parent makes the account with their own email.
// Where the account was made is saved as user_metadata.made_in ("portal" or "vault"), so signing in later lands
// there (Dec 10, 2026). Accounts made before that have no made_in and count as portal accounts.
// If the email belongs to an approved ambassador who doesn't have a login yet, it makes the login first.
// Tutors are set up by Thinkr. Then it asks Supabase to send its "set your password" email, which goes out
// through Resend. It always answers the same way, so it never tells anyone whether an email is on file.
// The link lasts LINK_MINUTES (Supabase: Sign In / Providers, Email OTP expiration, 3600 seconds).
// Just before sending, the exact expiry time in Eastern time goes into the user's metadata as
// link_expires, so the "Reset password" email template can print it, and it's cleared right after.
// Looking someone up by email uses portal_auth_user_id (service role only), so it works past 1,000 accounts.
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
const ROLES = ["ambassador", "tutor", "family", "vault"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return json({ error: "Enter a valid email." }, 400);
  const role = ROLES.includes(String(body.for)) ? String(body.for) : "";
  const forAmb = role === "ambassador";
  const selfServe = role === "family" || role === "vault";
  // Exact match only: escape the characters ilike treats as wildcards.
  const exact = email.replace(/[\\%_]/g, (c) => "\\" + c);
  // The password is always set on the portal page; a Vault account goes on to the Vault after that.
  const redirectTo = "https://thinkr.social/portal/" + (role ? "?for=" + (role === "vault" ? "family" : role) : "");

  const url = Deno.env.get("SUPABASE_URL")!;
  const service = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const findUser = async (): Promise<string | undefined> => {
    const { data, error } = await service.rpc("portal_auth_user_id", { p_email: email });
    if (error) console.log("User lookup failed:", error.message);
    return (data as string | null) ?? undefined;
  };
  const makeUser = async (madeIn?: string) => {
    const pw = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, "0")).join("");
    const created = await service.auth.admin.createUser({ email, password: pw, email_confirm: true,
      ...(madeIn ? { user_metadata: { made_in: madeIn } } : {}) });
    return created.error ? await findUser() : created.data.user!.id;
  };

  try {
    if (forAmb) {
      // An approved, active ambassador with no login yet gets one now.
      const { data: a } = await service.from("portal_ambassadors").select("id,user_id,active").ilike("email", exact).maybeSingle();
      if (a && a.active && !a.user_id) {
        const { data: tutor } = await service.from("portal_tutors").select("user_id").ilike("email", exact).maybeSingle();
        const userId = (tutor?.user_id as string | undefined) ?? await makeUser();
        if (userId) await service.from("portal_ambassadors")
          .update({ user_id: userId, must_change_password: false, updated_at: new Date().toISOString() }).eq("id", a.id);
      }
    }
    let uid = await findUser();
    // Students and families make their own account. Opening the emailed link proves the email is theirs.
    if (!uid && selfServe) uid = await makeUser(role === "vault" ? "vault" : "portal");
    if (uid) await service.auth.admin.updateUserById(uid, { user_metadata: { link_expires: expiryText(Date.now() + LINK_MINUTES * 60000) } });
    try {
      if (uid) {
        const { error } = await service.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) console.log("Reset email not sent:", error.message);
      }
    } finally {
      if (uid) await service.auth.admin.updateUserById(uid, { user_metadata: { link_expires: null } });
    }
  } catch (err) {
    console.log("Login help failed:", (err as Error).message);
  }
  return json({ ok: true });
});
