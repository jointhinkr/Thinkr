"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import AuthShell from "@/components/auth-shell";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    const { error } = await createClient().auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) return setError(/confirm/i.test(error.message) ? "Confirm your email first. Check your inbox and spam folder." : "That email and password don't match.");
    router.push("/");
    router.refresh();
  }

  return (
    <AuthShell>
      <div>
        <h1 style={{ fontSize: 34 }}>Welcome back</h1>
        <p className="muted small">Sign in to share thoughts and keep your shelves.</p>
      </div>
      <form onSubmit={handleSubmit} className="stack" style={{ gap: 14 }}>
        <label className="field">Email<input id="li-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <label className="field">Password<input id="li-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        {error && <p className="msg err" role="alert">{error}</p>}
        <button type="submit" className="btn stamp" disabled={loading}>{loading ? "Signing in…" : "Sign in"}</button>
      </form>
      <p className="small muted">New here? <Link href="/signup">Create an account</Link></p>
    </AuthShell>
  );
}
