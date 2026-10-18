"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function JoinClubButton({ clubId, joined, canJoin, signedIn }: { clubId: string; joined: boolean; canJoin: boolean; signedIn: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!signedIn) return <Link href="/signup" className="btn stamp sm">Join Thinkr to join this club</Link>;
  if (!joined && !canJoin) return <span className="small muted">This club isn&apos;t taking new members online.</span>;

  async function toggle() {
    setBusy(true); setErr("");
    const supabase = createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setBusy(false); return; }
    const { error } = joined
      ? await supabase.from("club_members").delete().eq("club_id", clubId).eq("uid", user.id)
      : await supabase.from("club_members").insert({ id: `${clubId}__${user.id}`, club_id: clubId, uid: user.id });
    setBusy(false);
    if (error) return setErr("Couldn't update. Try again.");
    router.refresh();
  }

  return (
    <span className="row">
      <button type="button" className={`btn sm${joined ? " ghost" : " stamp"}`} onClick={toggle} disabled={busy}>{joined ? "Leave club" : "Join club"}</button>
      {err && <span className="msg err">{err}</span>}
    </span>
  );
}
