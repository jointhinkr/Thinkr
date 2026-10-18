"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import BookCover from "@/components/book-cover";
import { themeLabel, timeAgo, type Thought, type Viewer } from "@/lib/books";

export default function ThoughtCard({ t, viewer, showBook = true }: { t: Thought; viewer: Viewer; showBook?: boolean }) {
  const router = useRouter();
  // Mature posts are veiled for signed-out visitors and readers under 18. Spoilers are veiled for everyone.
  const veilMature = t.mature && (!viewer || viewer.isMinor);
  const [open, setOpen] = useState(!(veilMature || t.spoiler));
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const mine = viewer?.id === t.author_id;
  const name = t.author?.display_name || t.author?.username || "A reader";

  async function report(e: React.FormEvent) {
    e.preventDefault();
    if (!viewer) return;
    const { error } = await createClient().from("book_reports").insert({ reporter_id: viewer.id, thought_id: t.id, reason: reason.trim() || "No reason given" });
    setNote(error ? (error.code === "23505" ? "You already reported this." : "Couldn't send the report.") : "Thanks. A moderator will review it.");
    setReporting(false);
  }
  async function remove() {
    const { error } = await createClient().from("book_thoughts").delete().eq("id", t.id);
    if (!error) router.refresh();
    else setNote("Couldn't delete.");
  }

  return (
    <article className={`thought${showBook && t.book ? "" : " no-book"}`}>
      {showBook && t.book && (
        <Link href={`/books/${t.book_id}`} aria-hidden="true" tabIndex={-1}>
          <BookCover coverId={t.book.cover_id} title={t.book.title} size="S" />
        </Link>
      )}
      <div style={{ minWidth: 0 }}>
        <div className="who">
          {t.author ? <Link href={`/u/${t.author.username}`}>{name}</Link> : <span>{name}</span>}
          <span>· {timeAgo(t.created_at)}</span>
          <span className="tag">{themeLabel(t.theme)}</span>
          {t.mature && <span className="tag warn">Mature themes</span>}
          {t.spoiler && <span className="tag">Spoilers</span>}
          {t.hidden && <span className="tag warn">Hidden pending review</span>}
        </div>
        {showBook && t.book && (
          <div style={{ marginTop: 4 }}>
            <Link href={`/books/${t.book_id}`} className="booklink">{t.book.title}</Link>
            {t.book.authors?.[0] && <span className="muted small"> by {t.book.authors[0]}</span>}
          </div>
        )}
        {open ? (
          <>
            {t.quote && <blockquote>{t.quote}</blockquote>}
            <p className="body">{t.body}</p>
          </>
        ) : (
          <div className="veil">
            <span>{t.spoiler ? "This thought contains spoilers." : "This thought discusses mature themes from the book."}</span>
            <button type="button" className="btn ghost sm" onClick={() => setOpen(true)}>Show</button>
          </div>
        )}
        <div className="foot">
          {mine || viewer?.isAdmin ? (
            <button type="button" className="linkish" onClick={remove}>Delete</button>
          ) : viewer ? (
            <button type="button" className="linkish" onClick={() => setReporting((r) => !r)}>Report</button>
          ) : null}
          {note && <span>{note}</span>}
        </div>
        {reporting && (
          <form onSubmit={report} className="row" style={{ marginTop: 10 }}>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="What's wrong with this post?" aria-label="Report reason" style={{ flex: 1, minWidth: 200 }} />
            <button className="btn sm" type="submit">Send report</button>
          </form>
        )}
      </div>
    </article>
  );
}
