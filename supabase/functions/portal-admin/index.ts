// Thinkr tutor portal admin actions. Only users listed in portal_admins can call these.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const service = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who, error: whoErr } = await service.auth.getUser(token);
  if (whoErr || !who?.user) return json({ error: "Please sign in again." }, 401);
  const { data: adminRow } = await service.from("portal_admins").select("user_id").eq("user_id", who.user.id).maybeSingle();
  if (!adminRow) return json({ error: "Only Thinkr admins can do this." }, 403);

  let body: Record<string, any>;
  try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
  const action = body.action;

  const goodPassword = (p: unknown) => typeof p === "string" && p.length >= 10;
  const goodEmail = (e: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);

  // Reuse an existing login with this email if there is one, otherwise create it.
  async function loginFor(email: string, password: string): Promise<{ id?: string; error?: string }> {
    const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
    if (!created.error) return { id: created.data.user!.id };
    const { data: list } = await service.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const existing = list?.users.find((u) => (u.email ?? "").toLowerCase() === email);
    if (!existing) return { error: created.error.message };
    const upd = await service.auth.admin.updateUserById(existing.id, { password, email_confirm: true });
    if (upd.error) return { error: upd.error.message };
    return { id: existing.id };
  }

  if (action === "create_tutor") {
    const email = String(body.email ?? "").trim().toLowerCase();
    const first = String(body.first_name ?? "").trim();
    const initial = String(body.last_initial ?? "").trim().slice(0, 1).toUpperCase();
    if (!goodEmail(email)) return json({ error: "Enter a valid email." }, 400);
    if (!first || !initial) return json({ error: "First name and last initial are required." }, 400);
    if (!goodPassword(body.password)) return json({ error: "Temporary password needs at least 10 characters." }, 400);

    const login = await loginFor(email, body.password);
    if (login.error) return json({ error: login.error }, 400);
    const userId = login.id!;

    const row = {
      user_id: userId, email, first_name: first, last_initial: initial, active: true, must_change_password: true,
      full_name: body.full_name ?? null, school: body.school ?? null, phone: body.phone ?? null,
      is_minor: !!body.is_minor, parent_name: body.parent_name ?? null, parent_email: body.parent_email ?? null,
      level: body.level || null, year: body.year ?? null,
      classes: Array.isArray(body.classes) ? body.classes : [],
      languages: Array.isArray(body.languages) ? body.languages : [],
    };
    const { error } = await service.from("portal_tutors").upsert(row, { onConflict: "user_id" });
    if (error) return json({ error: error.message }, 400);
    // An approved ambassador with the same email gets linked to this login.
    await service.from("portal_ambassadors").update({ user_id: userId }).is("user_id", null).ilike("email", email);
    return json({ ok: true, user_id: userId });
  }

  // Login for an ambassador who isn't a tutor. Tutors who are ambassadors keep their tutor login.
  if (action === "create_ambassador_login") {
    const { data: a } = await service.from("portal_ambassadors").select("*").eq("id", body.ambassador_id).maybeSingle();
    if (!a) return json({ error: "Ambassador not found." }, 404);
    const email = String(body.email || a.email || "").trim().toLowerCase();
    if (!goodEmail(email)) return json({ error: "Add their email first." }, 400);
    if (!goodPassword(body.password)) return json({ error: "Temporary password needs at least 10 characters." }, 400);
    const { data: tutor } = await service.from("portal_tutors").select("user_id").ilike("email", email).maybeSingle();
    if (tutor) {
      await service.from("portal_ambassadors").update({ user_id: tutor.user_id, email, updated_at: new Date().toISOString() }).eq("id", a.id);
      return json({ ok: true, tutor: true, user_id: tutor.user_id });
    }
    const login = await loginFor(email, body.password);
    if (login.error) return json({ error: login.error }, 400);
    const { error } = await service.from("portal_ambassadors")
      .update({ user_id: login.id, email, must_change_password: true, updated_at: new Date().toISOString() }).eq("id", a.id);
    if (error) return json({ error: error.message }, 400);
    await service.auth.admin.updateUserById(login.id!, { ban_duration: "none" });
    return json({ ok: true, user_id: login.id });
  }

  if (action === "reset_password") {
    if (!goodPassword(body.password)) return json({ error: "Temporary password needs at least 10 characters." }, 400);
    const { data: t } = await service.from("portal_tutors").select("user_id").eq("user_id", body.user_id).maybeSingle();
    const { data: a } = await service.from("portal_ambassadors").select("id").eq("user_id", body.user_id).maybeSingle();
    if (!t && !a) return json({ error: "Tutor not found." }, 404);
    const upd = await service.auth.admin.updateUserById(body.user_id, { password: body.password });
    if (upd.error) return json({ error: upd.error.message }, 400);
    if (t) await service.from("portal_tutors").update({ must_change_password: true }).eq("user_id", body.user_id);
    if (a) await service.from("portal_ambassadors").update({ must_change_password: true }).eq("user_id", body.user_id);
    return json({ ok: true });
  }

  if (action === "set_active") {
    const { data: t } = await service.from("portal_tutors").select("user_id").eq("user_id", body.user_id).maybeSingle();
    if (!t) return json({ error: "Tutor not found." }, 404);
    const active = !!body.active;
    const patch: Record<string, unknown> = { active };
    if (!active) patch.published = false;
    await service.from("portal_tutors").update(patch).eq("user_id", body.user_id);
    // A removed tutor's login is blocked until Cami turns them back on, unless they're still an active ambassador.
    const { data: amb } = await service.from("portal_ambassadors").select("id").eq("user_id", body.user_id).eq("active", true).maybeSingle();
    if (active || !amb) await service.auth.admin.updateUserById(body.user_id, { ban_duration: active ? "none" : "876000h" });
    return json({ ok: true });
  }

  // Remove or restore an ambassador. Someone who is only an ambassador can't sign in while removed.
  if (action === "set_ambassador_active") {
    const { data: a } = await service.from("portal_ambassadors").select("*").eq("id", body.ambassador_id).maybeSingle();
    if (!a) return json({ error: "Ambassador not found." }, 404);
    const active = !!body.active;
    await service.from("portal_ambassadors").update({ active, updated_at: new Date().toISOString() }).eq("id", a.id);
    if (a.user_id) {
      const { data: t } = await service.from("portal_tutors").select("active").eq("user_id", a.user_id).maybeSingle();
      const { data: adm } = await service.from("portal_admins").select("user_id").eq("user_id", a.user_id).maybeSingle();
      if (!adm && !(t && t.active)) await service.auth.admin.updateUserById(a.user_id, { ban_duration: active ? "none" : "876000h" });
    }
    return json({ ok: true });
  }

  return json({ error: "Unknown action" }, 400);
});
