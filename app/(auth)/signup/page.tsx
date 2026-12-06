"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import AuthShell from "@/components/auth-shell";

function ageOn(dob: string): number | null {
  const d = new Date(`${dob}T00:00:00`);
  if (isNaN(d.getTime())) return null;
  const now = new Date();
  let a = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) a--;
  return a;
}

export default function SignupPage() {
  const router = useRouter();
  const [form, setForm] = useState({ email: "", password: "", username: "", display_name: "", birthdate: "" });
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [confirmSent, setConfirmSent] = useState(false);
  const [tooYoung, setTooYoung] = useState(false);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const age = form.birthdate ? ageOn(form.birthdate) : null;
  const teen = age !== null && age >= 13 && age < 18;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (age === null || age > 120) return setError("Enter your real date of birth.");
    if (age < 13) return setTooYoung(true);
    if (!agree) return setError("Please agree to the Terms to continue.");
    setLoading(true);
    const { data, error } = await createClient().auth.signUp({
      email: form.email,
      password: form.password,
      options: {
        data: {
          username: form.username.toLowerCase().replace(/\s+/g, "_"),
          display_name: form.display_name || form.username,
          birthdate: form.birthdate,
        },
      },
    });
    setLoading(false);
    if (error) {
      setError(/13 and up/i.test(error.message) ? "Thinkr accounts are for readers 13 and up." : /already/i.test(error.message) ? "That email or username is taken." : error.message);
    } else if (data.session) {
      router.push("/books");
      router.refresh();
    } else {
      setConfirmSent(true);
    }
  }

  if (tooYoung) {
    return (
      <AuthShell>
        <h1 style={{ fontSize: 30 }}>Thinkr accounts start at 13</h1>
        <p className="muted">You can still browse every book, read what people think, and use the free reading links. Ask a parent or teacher about joining when you turn 13.</p>
        <Link href="/" className="btn stamp" style={{ alignSelf: "flex-start" }}>Browse Thinkr</Link>
      </AuthShell>
    );
  }

  if (confirmSent) {
    return (
      <AuthShell>
        <h1 style={{ fontSize: 30 }}>Check your email</h1>
        <p className="muted">We sent a confirmation link to <b>{form.email}</b>. Click it to activate your account, then sign in. If it isn&apos;t there, check your spam folder.</p>
        <Link href="/login" className="btn stamp" style={{ alignSelf: "flex-start" }}>Go to sign in</Link>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <div>
        <h1 style={{ fontSize: 34 }}>Join Thinkr</h1>
        <p className="muted small">A social network for readers, ages 13 and up.</p>
      </div>
      <form onSubmit={handleSubmit} className="stack" style={{ gap: 14 }}>
        <label className="field">Name people see<input id="su-name" value={form.display_name} onChange={set("display_name")} maxLength={50} placeholder="First name or a nickname" /></label>
        <label className="field">Username<input id="su-username" value={form.username} onChange={set("username")} required minLength={3} maxLength={30} pattern="[a-zA-Z0-9_]+" placeholder="letters, numbers, underscores" /></label>
        <label className="field">Date of birth<input id="su-dob" type="date" value={form.birthdate} onChange={set("birthdate")} required max={new Date().toISOString().slice(0, 10)} /></label>
        {teen && <p className="tiny muted">Readers under 18 get safer defaults: posts with mature themes stay behind a warning. Please make sure a parent or guardian knows you&apos;re joining.</p>}
        <label className="field">Email<input id="su-email" type="email" value={form.email} onChange={set("email")} required /></label>
        <label className="field">Password<input id="su-password" type="password" value={form.password} onChange={set("password")} required minLength={8} placeholder="At least 8 characters" /></label>
        <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />I agree to the <Link href="/terms" target="_blank">Terms</Link> and <Link href="/privacy" target="_blank">Privacy Policy</Link></label>
        {error && <p className="msg err" role="alert">{error}</p>}
        <button type="submit" className="btn stamp" disabled={loading}>{loading ? "Creating your account…" : "Create account"}</button>
      </form>
      <p className="small muted">Already have an account? <Link href="/login">Sign in</Link></p>
    </AuthShell>
  );
}
