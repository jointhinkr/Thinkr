import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getThoughts, getViewer, SHELVES, type Reader } from "@/lib/books";
import BookCover from "@/components/book-cover";
import ThoughtCard from "@/components/thought-card";

type Props = { params: Promise<{ username: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { username } = await params;
  return { title: `@${username}` };
}

export default async function ReaderPage({ params }: Props) {
  const { username } = await params;
  const supabase = await createClient();
  const { data } = await supabase.rpc("reader_by_username", { u: username });
  const reader = (data as (Reader & { bio: string | null; created_at: string })[] | null)?.[0];
  if (!reader) notFound();

  const viewer = await getViewer(supabase);
  const [{ data: shelved }, thoughts] = await Promise.all([
    supabase.from("book_shelves").select("shelf, added_at, book:books(id, title, authors, cover_id)").eq("user_id", reader.id).order("added_at", { ascending: false }),
    getThoughts(supabase, { authorId: reader.id }),
  ]);
  type Row = { shelf: string; book: { id: string; title: string; authors: string[]; cover_id: number | null } | { id: string; title: string; authors: string[]; cover_id: number | null }[] | null };
  const rows = ((shelved ?? []) as Row[]).map((r) => ({ shelf: r.shelf, book: Array.isArray(r.book) ? r.book[0] : r.book })).filter((r) => r.book);
  const isMe = viewer?.id === reader.id;
  const since = new Date(reader.created_at).toLocaleDateString("en-US", { month: "long", year: "numeric" });

  return (
    <div className="wrap page stack" style={{ gap: 30 }}>
      <section className="stack" style={{ gap: 6 }}>
        <p className="eyebrow">Reader since {since}</p>
        <h1 style={{ fontSize: "clamp(34px,6vw,58px)" }}>{reader.display_name || reader.username}</h1>
        <p className="mono small muted">@{reader.username}</p>
        {reader.bio && <p style={{ maxWidth: "60ch" }}>{reader.bio}</p>}
      </section>

      {SHELVES.map((s) => {
        const books = rows.filter((r) => r.shelf === s.id);
        return (
          <section key={s.id} className="shelf-row">
            <h2>{s.label} <span className="n">{books.length}</span></h2>
            {books.length ? (
              <div className="book-grid">
                {books.map(({ book }) => book && (
                  <Link key={book.id} href={`/books/${book.id}`} className="book-tile">
                    <BookCover coverId={book.cover_id} title={book.title} />
                    <span className="t">{book.title}</span>
                    <span className="a">{book.authors?.[0] ?? ""}</span>
                  </Link>
                ))}
              </div>
            ) : (
              <p className="small muted">{isMe ? <>Nothing here yet. <Link href="/books">Find a book</Link> and add it to this shelf.</> : "Nothing here yet."}</p>
            )}
          </section>
        );
      })}

      <section className="stack">
        <h2 style={{ fontSize: 26 }}>Thoughts</h2>
        {thoughts.length ? (
          <div className="feed">{thoughts.map((t) => <ThoughtCard key={t.id} t={t} viewer={viewer} />)}</div>
        ) : (
          <p className="small muted">No thoughts shared yet.</p>
        )}
      </section>
    </div>
  );
}
