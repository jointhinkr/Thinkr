import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/books";
import BookCover from "@/components/book-cover";
import ListClubForm from "@/components/list-club-form";

export const metadata: Metadata = { title: "Book clubs" };
export const dynamic = "force-dynamic";

type ClubRow = {
  id: string; name: string; type: string | null; city: string | null; country: string | null;
  about: string | null; verified: boolean; founding: boolean; base_members: number | null; open_global: boolean;
  book: { id: string; title: string; cover_id: number | null } | { id: string; title: string; cover_id: number | null }[] | null;
};

export default async function ClubsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  const supabase = await createClient();
  const viewer = await getViewer(supabase);
  const [{ data: clubs }, { data: members }] = await Promise.all([
    supabase.from("clubs").select("id, name, type, city, country, about, verified, founding, base_members, open_global, book:books(id, title, cover_id)"),
    supabase.from("club_members").select("club_id"),
  ]);
  const count = (id: string) => (members ?? []).filter((m) => m.club_id === id).length;
  const term = q.trim().toLowerCase();
  const list = ((clubs ?? []) as ClubRow[])
    .filter((c) => !term || [c.name, c.city, c.country, c.type].join(" ").toLowerCase().includes(term))
    .sort((a, b) => Number(b.founding) - Number(a.founding) || Number(b.verified) - Number(a.verified) || a.name.localeCompare(b.name));

  return (
    <div className="wrap page stack" style={{ gap: 24 }}>
      <div className="stack" style={{ gap: 10 }}>
        <h1 style={{ fontSize: "clamp(34px,5vw,52px)" }}>Book clubs</h1>
        <p className="muted" style={{ maxWidth: "60ch" }}>School clubs, philosophy circles, church study groups, and friends reading the same book from different countries. Join one, or start your own.</p>
        <form action="/clubs" className="row" style={{ maxWidth: 520 }}>
          <input name="q" type="search" defaultValue={q} placeholder="Search by name, city, or country" aria-label="Search clubs" style={{ flex: 1, minWidth: 200 }} />
          <button className="btn ghost" type="submit">Search</button>
        </form>
      </div>

      {list.length ? (
        <div className="club-grid">
          {list.map((c) => {
            const book = Array.isArray(c.book) ? c.book[0] : c.book;
            const n = count(c.id) + (c.base_members ?? 0);
            return (
              <Link key={c.id} href={`/clubs/${c.id}`} className={`club${c.founding ? " founding" : ""}`}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="eyebrow">{[c.city, c.country].filter(Boolean).join(", ")}</span>
                  <span className={`tag${c.verified ? " ok" : ""}`}>{c.founding ? "Founding club" : c.verified ? "Verified" : "New"}</span>
                </div>
                <h3>{c.name}</h3>
                {c.about && <p className="small muted" style={{ display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{c.about}</p>}
                {book && (
                  <div className="reading">
                    <BookCover coverId={book.cover_id} title={book.title} size="S" />
                    <span><span className="eyebrow">Reading now</span><br />{book.title}</span>
                  </div>
                )}
                <span className="tiny mono muted">{n} member{n === 1 ? "" : "s"}{c.open_global ? " · open to readers anywhere" : ""}</span>
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="empty"><h3>{term ? "No clubs match that search" : "No clubs yet"}</h3><p className="muted">Start the first one below.</p></div>
      )}

      <section className="stack" id="start">
        <h2 style={{ fontSize: 30 }}>Start a club</h2>
        <ListClubForm signedIn={!!viewer} />
      </section>
    </div>
  );
}
