"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Shown on a book page to people who run a club.
export default function ClubBookButton({ bookId, clubs }: { bookId: string; clubs: { id: string; name: string; current_book_id: string | null }[] }) {
  const router = useRouter();
  const [clubId, setClubId] = useState(clubs[0]?.id ?? "");
  const [msg, setMsg] = useState("");
  const club = clubs.find((c) => c.id === clubId);
  const already = club?.current_book_id === bookId;

  async function set() {
    setMsg("");
    const res = await fetch("/api/clubs/book", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clubId, bookId }) });
    const json = await res.json().catch(() => ({}));
    setMsg(res.ok ? "Set as your club's current read." : json.error || "Couldn't set it.");
    if (res.ok) router.refresh();
  }

  return (
    <div className="row small">
      {clubs.length > 1 && (
        <select value={clubId} onChange={(e) => setClubId(e.target.value)} style={{ width: "auto" }} aria-label="Your club">
          {clubs.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}
      <button type="button" className="btn ghost sm" onClick={set} disabled={already}>
        {already ? `Current read for ${club?.name}` : `Make this ${clubs.length > 1 ? "the club's" : `${club?.name}'s`} current read`}
      </button>
      {msg && <span className="msg">{msg}</span>}
    </div>
  );
}
