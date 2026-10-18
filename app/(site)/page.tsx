import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getThoughts, getViewer, THEMES } from "@/lib/books";
import ThoughtCard from "@/components/thought-card";

export const dynamic = "force-dynamic";

const STARTERS = [
  { q: "Meditations Marcus Aurelius", label: "Meditations" },
  { q: "Things Fall Apart", label: "Things Fall Apart" },
  { q: "Siddhartha Hesse", label: "Siddhartha" },
  { q: "Cien años de soledad", label: "Cien años de soledad" },
  { q: "The Republic Plato", label: "The Republic" },
  { q: "Tao Te Ching", label: "Tao Te Ching" },
];

export default async function Home({ searchParams }: { searchParams: Promise<{ theme?: string }> }) {
  const { theme } = await searchParams;
  const supabase = await createClient();
  const [viewer, thoughts] = await Promise.all([getViewer(supabase), getThoughts(supabase, { theme })]);
  const active = THEMES.find((t) => t.id === theme);

  return (
    <div className="wrap page">
      {!viewer && (
        <section className="hero">
          <div>
            <p className="eyebrow">A social network for readers</p>
            <h1>Read it.<br />Then <em>think out loud.</em></h1>
            <p className="lede">Share what books make you think, from philosophy and poetry to scripture, history, and novels from every culture. Find free ways to read them, and start a book club with readers anywhere.</p>
            <div className="row" style={{ marginTop: 20 }}>
              <Link href="/signup" className="btn stamp">Join Thinkr</Link>
              <Link href="/books" className="btn ghost">Find a book</Link>
            </div>
          </div>
          <div className="card-stamp" aria-hidden="true">
            <div className="big">DATE DUE: NOW</div>
            <div className="line"><span>BORROWER</span><span>YOU</span></div>
            <div className="line"><span>THEMES</span><span>ALL OF THEM</span></div>
            <div className="line"><span>COST</span><span>FREE</span></div>
          </div>
        </section>
      )}

      <div className="split">
        <section className="stack">
          <div className="row" style={{ justifyContent: "space-between", alignItems: "baseline" }}>
            <h2 style={{ fontSize: 32 }}>{active ? `${active.label} thoughts` : "Latest thoughts"}</h2>
            {viewer && <Link href="/books" className="btn stamp sm">Share a thought</Link>}
          </div>
          <nav className="chips" aria-label="Filter by theme">
            <Link href="/" className="chip" aria-current={!active ? "true" : undefined}>All</Link>
            {THEMES.map((t) => (
              <Link key={t.id} href={`/?theme=${t.id}`} className="chip" aria-current={active?.id === t.id ? "true" : undefined}>{t.label}</Link>
            ))}
          </nav>
          {thoughts.length ? (
            <div className="feed">
              {thoughts.map((t) => <ThoughtCard key={t.id} t={t} viewer={viewer} />)}
            </div>
          ) : (
            <div className="empty">
              <h3>{active ? `No ${active.label.toLowerCase()} thoughts yet` : "No thoughts yet"}</h3>
              <p className="muted">Find a book you&apos;re reading and be the first to say something about it.</p>
              <div><Link href="/books" className="btn sm" style={{ marginTop: 8 }}>Find a book</Link></div>
            </div>
          )}
        </section>

        <aside className="stack">
          <div className="panel stack" style={{ gap: 10 }}>
            <p className="eyebrow">Start somewhere</p>
            <div className="chips">
              {STARTERS.map((s) => <Link key={s.q} href={`/books?q=${encodeURIComponent(s.q)}`} className="chip">{s.label}</Link>)}
            </div>
          </div>
          <div className="panel stack" style={{ gap: 8 }}>
            <p className="eyebrow">Read for free</p>
            <p className="small">Every book page links to legal free copies when they exist: Project Gutenberg, Standard Ebooks, and Open Library, plus your nearest library.</p>
          </div>
          <div className="panel stack" style={{ gap: 8 }}>
            <p className="eyebrow">Book clubs</p>
            <p className="small">Read together with a club near you or across the world. TBR Book Club in Miami is our founding club.</p>
            <div><Link href="/clubs" className="btn ghost sm">Browse clubs</Link></div>
          </div>
        </aside>
      </div>
    </div>
  );
}
