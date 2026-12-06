import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { getThoughts, getViewer } from "@/lib/books";
import BookCover from "@/components/book-cover";
import ThoughtCard from "@/components/thought-card";
import ThoughtComposer from "@/components/thought-composer";
import JoinClubButton from "@/components/join-club-button";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const supabase = await createClient();
  const { data } = await supabase.from("clubs").select("name").eq("id", id).maybeSingle();
  return { title: data?.name ?? "Club" };
}

export default async function ClubPage({ params }: Props) {
  const { id } = await params;
  const supabase = await createClient();
  const viewer = await getViewer(supabase);
  const { data: club } = await supabase
    .from("clubs")
    .select("id, name, type, city, country, lang, social, meets, about, verified, founding, base_members, open_global, owner, book:books(id, title, authors, cover_id)")
    .eq("id", id)
    .maybeSingle();
  if (!club) notFound();

  const [{ data: members }, thoughts] = await Promise.all([
    supabase.from("club_members").select("uid").eq("club_id", id),
    getThoughts(supabase, { clubId: id }),
  ]);
  const book = (Array.isArray(club.book) ? club.book[0] : club.book) as { id: string; title: string; authors: string[]; cover_id: number | null } | null;
  const isOwner = !!viewer && viewer.id === club.owner;
  const isMember = !!viewer && (members ?? []).some((m) => m.uid === viewer.id);
  const n = (members?.length ?? 0) + (club.base_members ?? 0);

  return (
    <div className="wrap page stack" style={{ gap: 28 }}>
      <Link href="/clubs" className="eyebrow" style={{ textDecoration: "none" }}>← All clubs</Link>
      <section className="stack" style={{ gap: 10 }}>
        <div className="row">
          <span className={`tag${club.verified ? " ok" : ""}`}>{club.founding ? "Founding club" : club.verified ? "Verified" : "New"}</span>
          <span className="eyebrow">{[club.type, [club.city, club.country].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</span>
        </div>
        <h1 style={{ fontSize: "clamp(36px,6vw,64px)", lineHeight: 1 }}>{club.name}</h1>
        {club.about && <p className="muted" style={{ maxWidth: "62ch", fontSize: 17 }}>{club.about}</p>}
        <p className="tiny mono muted">
          {n} member{n === 1 ? "" : "s"}{club.meets ? ` · meets ${club.meets.toLowerCase()}` : ""}{club.lang ? ` · ${club.lang}` : ""}{club.social ? ` · ${club.social}` : ""}
        </p>
        <div className="row">
          {isOwner ? <span className="tag ok">You run this club</span> : <JoinClubButton clubId={club.id} joined={isMember} canJoin={club.open_global} signedIn={!!viewer} />}
        </div>
      </section>

      <div className="split">
        <section className="stack">
          <h2 style={{ fontSize: 28 }}>Club discussion</h2>
          {book ? (
            isOwner || isMember ? (
              <ThoughtComposer bookId={book.id} bookTitle={book.title} clubId={club.id} signedIn={!!viewer} />
            ) : (
              <div className="panel small">Join the club to post in its discussion. Anyone can read it.</div>
            )
          ) : (
            <div className="panel small">
              {isOwner ? <>Pick what the club reads next: open any <Link href="/books">book page</Link> and choose “Make this the current read.”</> : "The club hasn't picked a book yet."}
            </div>
          )}
          {thoughts.length ? (
            <div className="feed">{thoughts.map((t) => <ThoughtCard key={t.id} t={t} viewer={viewer} />)}</div>
          ) : (
            <div className="empty"><h3>No posts yet</h3><p className="muted">Club members&apos; thoughts on the current read show up here.</p></div>
          )}
        </section>
        <aside className="stack">
          <p className="eyebrow">Reading now</p>
          {book ? (
            <Link href={`/books/${book.id}`} className="book-tile" style={{ maxWidth: 200 }}>
              <BookCover coverId={book.cover_id} title={book.title} />
              <span className="t">{book.title}</span>
              <span className="a">{book.authors?.[0] ?? ""}</span>
              <span className="tiny" style={{ color: "var(--stamp)" }}>Free ways to read it →</span>
            </Link>
          ) : (
            <p className="small muted">No book picked yet.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
