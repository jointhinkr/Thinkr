import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getBook } from "@/lib/openlibrary";
import { createClient } from "@/lib/supabase/server";
import { getThoughts, getViewer, SHELVES, THEMES } from "@/lib/books";
import BookCover from "@/components/book-cover";
import ShelfButtons from "@/components/shelf-buttons";
import ThoughtComposer from "@/components/thought-composer";
import ThoughtCard from "@/components/thought-card";
import ClubBookButton from "@/components/club-book-button";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const book = await getBook(id);
  if (!book) return { title: "Book not found" };
  return {
    title: book.title,
    description: `Thoughts on ${book.title}${book.authors[0] ? ` by ${book.authors[0]}` : ""}, and free ways to read it.`,
  };
}

// Guess a starting theme from Open Library subjects.
function guessTheme(subjects: string[]): string {
  const s = subjects.join(" ").toLowerCase();
  const rules: [string, RegExp][] = [
    ["philosophy", /philosoph|ethic|stoic|metaphysic/],
    ["spiritual", /relig|spiritual|bible|buddh|islam|christian|hindu|tao|mystic|sacred|god/],
    ["poetry", /poetry|poems|verse/],
    ["young-readers", /juvenile|children|young adult/],
    ["history", /history|histor/],
    ["science", /science|physics|biology|mathemat/],
    ["memoir", /biography|memoir|autobiograph/],
    ["politics", /politic|government|social|econom/],
    ["cultural", /culture|cultural|anthropolog|ethnic/],
    ["fiction", /fiction|novel|stories/],
  ];
  return rules.find(([, r]) => r.test(s))?.[0] ?? "other";
}

export default async function BookPage({ params }: Props) {
  const { id } = await params;
  const book = await getBook(id);
  if (!book) notFound();

  const supabase = await createClient();
  const viewer = await getViewer(supabase);
  const [thoughts, shelfCounts, myShelf, myClubs] = await Promise.all([
    getThoughts(supabase, { bookId: id }),
    supabase.from("book_shelves").select("shelf").eq("book_id", id).then(({ data }) => data ?? []),
    viewer
      ? supabase.from("book_shelves").select("shelf").eq("book_id", id).eq("user_id", viewer.id).maybeSingle().then(({ data }) => data?.shelf ?? null)
      : Promise.resolve(null),
    viewer
      ? supabase.from("clubs").select("id, name, current_book_id").eq("owner", viewer.id).then(({ data }) => data ?? [])
      : Promise.resolve([] as { id: string; name: string; current_book_id: string | null }[]),
  ]);
  const counts = Object.fromEntries(SHELVES.map((s) => [s.id, shelfCounts.filter((r) => r.shelf === s.id).length]));
  const theme = guessTheme(book.subjects);

  return (
    <div className="wrap page stack" style={{ gap: 32 }}>
      <section className="book-head">
        <BookCover coverId={book.coverId} title={book.title} size="L" />
        <div className="stack" style={{ gap: 12, minWidth: 0 }}>
          <p className="eyebrow">{THEMES.find((t) => t.id === theme)?.label ?? "Book"}{book.firstYear ? ` · first published ${book.firstYear}` : ""}</p>
          <h1>{book.title}</h1>
          {book.authors.length > 0 && <p style={{ fontSize: 18 }}>by {book.authors.join(", ")}</p>}
          <ShelfButtons bookId={book.id} current={myShelf} signedIn={!!viewer} />
          <p className="tiny muted mono">
            {counts.reading} reading · {counts.tbr} want to read · {counts.read} finished
          </p>
          {myClubs.length > 0 && <ClubBookButton bookId={book.id} clubs={myClubs} />}
        </div>
      </section>

      <div className="split">
        <section className="stack">
          {book.description && (
            <div className="stack" style={{ gap: 8 }}>
              <h2 style={{ fontSize: 26 }}>About the book</h2>
              <p className="muted" style={{ whiteSpace: "pre-line", maxWidth: "65ch" }}>{book.description}</p>
            </div>
          )}
          <h2 style={{ fontSize: 26, marginTop: 8 }}>Thoughts</h2>
          <ThoughtComposer bookId={book.id} bookTitle={book.title} signedIn={!!viewer} defaultTheme={theme} />
          {thoughts.length ? (
            <div className="feed">{thoughts.map((t) => <ThoughtCard key={t.id} t={t} viewer={viewer} showBook={false} />)}</div>
          ) : (
            <div className="empty"><h3>No thoughts yet</h3><p className="muted">Be the first to say what this book made you think.</p></div>
          )}
        </section>

        <aside className="stack">
          <div className="stack" style={{ gap: 10 }}>
            <p className="eyebrow">Read it free</p>
            <div className="free-links">
              {book.links.map((l) => (
                <a key={l.href} href={l.href} target="_blank" rel="noopener" className="free-link">
                  <span><b>{l.label}</b><span className="src">{l.source}</span></span>
                  <span className="go">Open ↗</span>
                </a>
              ))}
            </div>
            {book.links.every((l) => l.kind === "find") && (
              <p className="tiny muted">No free digital copy we know of. Libraries can lend it, often as a free ebook through apps like Libby.</p>
            )}
          </div>
          {book.subjects.length > 0 && (
            <div className="stack" style={{ gap: 8 }}>
              <p className="eyebrow">Subjects</p>
              <div className="chips">
                {book.subjects.slice(0, 8).map((s) => <Link key={s} href={`/books?q=${encodeURIComponent(s)}`} className="tag" style={{ textDecoration: "none" }}>{s}</Link>)}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
