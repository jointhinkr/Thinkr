"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { SHELVES } from "@/lib/books";

export default function ShelfButtons({ bookId, current, signedIn }: { bookId: string; current: string | null; signedIn: boolean }) {
  const router = useRouter();
  const [shelf, setShelf] = useState<string | null>(current);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  if (!signedIn) return <Link href="/signup" className="btn ghost sm">Join to keep shelves</Link>;

  async function pick(id: string) {
    const next = shelf === id ? null : id;
    setBusy(true); setErr("");
    const res = await fetch("/api/shelf", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ bookId, shelf: next }) });
    setBusy(false);
    if (!res.ok) return setErr("Couldn't save.");
    setShelf(next);
    router.refresh();
  }

  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="shelf-btns" role="group" aria-label="Add to a shelf">
        {SHELVES.map((s) => (
          <button key={s.id} type="button" className="chip" aria-pressed={shelf === s.id} disabled={busy} onClick={() => pick(s.id)}>
            {shelf === s.id ? "✓ " : ""}{s.label}
          </button>
        ))}
      </div>
      {err && <span className="msg err">{err}</span>}
    </div>
  );
}
