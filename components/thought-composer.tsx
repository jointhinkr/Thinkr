"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { THEMES } from "@/lib/books";

export default function ThoughtComposer({
  bookId,
  bookTitle,
  clubId,
  signedIn,
  defaultTheme = "other",
}: {
  bookId: string;
  bookTitle: string;
  clubId?: string;
  signedIn: boolean;
  defaultTheme?: string;
}) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [quote, setQuote] = useState("");
  const [showQuote, setShowQuote] = useState(false);
  const [theme, setTheme] = useState(defaultTheme);
  const [spoiler, setSpoiler] = useState(false);
  const [mature, setMature] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);

  if (!signedIn) {
    return (
      <div className="panel row" style={{ justifyContent: "space-between" }}>
        <span>Want to share what you think of <b>{bookTitle}</b>?</span>
        <span className="row"><Link href="/signup" className="btn stamp sm">Join Thinkr</Link><Link href="/login" className="btn ghost sm">Sign in</Link></span>
      </div>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/thoughts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ bookId, body, quote: showQuote ? quote : "", theme, spoiler, mature, clubId }),
    });
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ text: json.error || "Couldn't post.", err: true });
    setBody(""); setQuote(""); setShowQuote(false); setSpoiler(false); setMature(false);
    setMsg({ text: json.markedMature ? "Posted, with a mature-themes label." : "Posted." });
    router.refresh();
  }

  return (
    <form className="panel stack" onSubmit={submit}>
      <label className="field">
        Your thought on {bookTitle}
        <textarea id="thought-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} required placeholder="What stayed with you? What do you disagree with? What changed how you see things?" />
      </label>
      {showQuote ? (
        <label className="field">
          A line from the book
          <textarea id="thought-quote" value={quote} onChange={(e) => setQuote(e.target.value)} maxLength={600} style={{ minHeight: 64, fontFamily: "var(--display)" }} placeholder="Copy a short passage you want to talk about" />
        </label>
      ) : (
        <button type="button" className="linkish small" style={{ alignSelf: "flex-start" }} onClick={() => setShowQuote(true)}>Add a quote from the book</button>
      )}
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row">
          <label className="field" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            Theme
            <select id="thought-theme" value={theme} onChange={(e) => setTheme(e.target.value)} style={{ width: "auto" }}>
              {THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={spoiler} onChange={(e) => setSpoiler(e.target.checked)} />Spoilers</label>
          <label className="check"><input type="checkbox" checked={mature} onChange={(e) => setMature(e.target.checked)} />Mature themes</label>
        </div>
        <button className="btn stamp" type="submit" disabled={busy || !body.trim()}>{busy ? "Posting…" : "Post"}</button>
      </div>
      {msg && <p className={`msg${msg.err ? " err" : ""}`} role="status">{msg.text}</p>}
      <p className="tiny muted">Thinkr is for readers 13 and up. Talk about hard themes in books, but keep posts respectful and free of personal info.</p>
    </form>
  );
}
