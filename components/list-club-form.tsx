"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function ListClubForm({ signedIn }: { signedIn: boolean }) {
  const router = useRouter();
  const [f, setF] = useState({ name: "", type: "Book club", city: "", country: "", lang: "", about: "", meets: "In person", open: true });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);

  if (!signedIn) {
    return (
      <div className="panel row" style={{ justifyContent: "space-between" }}>
        <span>Sign in to start a club and invite readers.</span>
        <Link href="/signup" className="btn stamp sm">Join Thinkr</Link>
      </div>
    );
  }

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF((s) => ({ ...s, [k]: e.target.type === "checkbox" ? (e.target as HTMLInputElement).checked : e.target.value }));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setBusy(false); return setMsg({ text: "Sign in again to continue.", err: true }); }
    const slug = f.name.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "club";
    const id = `${slug}-${Math.random().toString(36).slice(2, 7)}`;
    const { error } = await supabase.from("clubs").insert({
      id, name: f.name.trim(), type: f.type, city: f.city.trim(), country: f.country.trim(), lang: f.lang.trim(),
      about: f.about.trim(), meets: f.meets, open_global: f.open, pillars: ["read"],
      verified: false, founding: false, base_members: 0, owner: user.id,
    });
    setBusy(false);
    if (error) return setMsg({ text: "Couldn't create the club. Try again.", err: true });
    router.push(`/clubs/${id}`);
  }

  return (
    <form className="panel form-grid" onSubmit={submit}>
      <label className="field">Club name<input id="club-name" required maxLength={80} value={f.name} onChange={set("name")} /></label>
      <label className="field">Kind of club
        <select id="club-type" value={f.type} onChange={set("type")}>
          <option>Book club</option><option>Philosophy circle</option><option>Faith or study group</option><option>Poetry circle</option><option>School club</option><option>Other</option>
        </select>
      </label>
      <label className="field">City<input id="club-city" required maxLength={60} value={f.city} onChange={set("city")} /></label>
      <label className="field">Country<input id="club-country" required maxLength={60} value={f.country} onChange={set("country")} /></label>
      <label className="field">Languages<input id="club-lang" maxLength={60} value={f.lang} onChange={set("lang")} placeholder="English, Spanish" /></label>
      <label className="field">Meets
        <select id="club-meets" value={f.meets} onChange={set("meets")}><option>In person</option><option>Online</option><option>Both</option></select>
      </label>
      <label className="field full">What your club reads and talks about
        <textarea id="club-about" maxLength={500} value={f.about} onChange={set("about")} />
      </label>
      <label className="check full"><input type="checkbox" checked={f.open} onChange={set("open")} />Readers anywhere can join</label>
      <div className="full row">
        <button className="btn stamp" type="submit" disabled={busy}>{busy ? "Creating…" : "Create club"}</button>
        {msg && <span className={`msg${msg.err ? " err" : ""}`}>{msg.text}</span>}
      </div>
      <p className="full tiny muted">New clubs show as “New” until Thinkr verifies them with a teacher, school, or organizer. Use a club name, not anyone&apos;s personal details.</p>
    </form>
  );
}
