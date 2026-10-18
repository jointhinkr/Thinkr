import Link from "next/link";
import type { Metadata } from "next";
import { searchBooks } from "@/lib/openlibrary";
import { createClient } from "@/lib/supabase/server";
import BookCover from "@/components/book-cover";

export const metadata: Metadata = { title: "Find a book" };

export default async function BooksPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const term = q.trim();
  const results = term ? await searchBooks(term) : [];

  // Without a search, show books readers here are talking about.
  let talked: { id: string; title: string; authors: string[]; cover_id: number | null }[] = [];
  if (!term) {
    const supabase = await createClient();
    const { data } = await supabase.from("books").select("id, title, authors, cover_id").order("created_at", { ascending: false }).limit(24);
    talked = data ?? [];
  }

  return (
    <div className="wrap page stack" style={{ gap: 24 }}>
      <div className="stack" style={{ gap: 10 }}>
        <h1 style={{ fontSize: "clamp(34px,5vw,52px)" }}>{term ? `Books matching “${term}”` : "Find a book"}</h1>
        <form action="/books" role="search" className="row" style={{ maxWidth: 620 }}>
          <input name="q" type="search" defaultValue={term} placeholder="Title, author, or subject: Rumi, stoicism, Isabel Allende…" aria-label="Search books" style={{ flex: 1, minWidth: 200 }} />
          <button className="btn" type="submit">Search</button>
        </form>
        <p className="tiny muted">Searching millions of books in every language through Open Library&apos;s free catalog.</p>
      </div>

      {term ? (
        results.length ? (
          <div className="book-grid">
            {results.map((b) => (
              <Link key={b.id} href={`/books/${b.id}`} className="book-tile">
                <BookCover coverId={b.coverId} title={b.title} />
                <span className="t">{b.title}</span>
                <span className="a">{b.authors[0] ?? "Unknown author"}{b.firstYear ? ` · ${b.firstYear}` : ""}</span>
              </Link>
            ))}
          </div>
        ) : (
          <div className="empty"><h3>No books found</h3><p className="muted">Try fewer words, the author&apos;s last name, or the original-language title.</p></div>
        )
      ) : talked.length ? (
        <section className="stack">
          <h2 style={{ fontSize: 28 }}>Books readers are talking about</h2>
          <div className="book-grid">
            {talked.map((b) => (
              <Link key={b.id} href={`/books/${b.id}`} className="book-tile">
                <BookCover coverId={b.cover_id} title={b.title} />
                <span className="t">{b.title}</span>
                <span className="a">{b.authors[0] ?? ""}</span>
              </Link>
            ))}
          </div>
        </section>
      ) : (
        <div className="empty"><h3>Search for any book to get started</h3><p className="muted">Open its page to see free ways to read it, add it to a shelf, and share what you think.</p></div>
      )}
    </div>
  );
}
