import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ensureBook } from "@/lib/ensure-book";
import { reviewPost } from "@/lib/moderation";
import { THEME_IDS } from "@/lib/books";

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to share a thought." }, { status: 401 });

  const b = await req.json().catch(() => ({}));
  const bookId = String(b.bookId ?? "");
  const body = String(b.body ?? "").trim();
  const quote = String(b.quote ?? "").trim();
  const theme = String(b.theme ?? "other");
  const clubId = b.clubId ? String(b.clubId) : null;

  if (!body) return NextResponse.json({ error: "Write your thought first." }, { status: 400 });
  if (body.length > 2000) return NextResponse.json({ error: "Keep it under 2,000 characters." }, { status: 400 });
  if (quote.length > 600) return NextResponse.json({ error: "Keep the quote under 600 characters." }, { status: 400 });
  if (!THEME_IDS.includes(theme)) return NextResponse.json({ error: "Pick a theme." }, { status: 400 });

  if (clubId) {
    const { data: member } = await supabase.from("club_members").select("id").eq("club_id", clubId).eq("uid", user.id).maybeSingle();
    const { data: club } = await supabase.from("clubs").select("owner").eq("id", clubId).maybeSingle();
    if (!club || (!member && club.owner !== user.id)) {
      return NextResponse.json({ error: "Join the club to post in its discussion." }, { status: 403 });
    }
  }

  if (!(await ensureBook(supabase, bookId))) {
    return NextResponse.json({ error: "We couldn't find that book. Try again in a moment." }, { status: 400 });
  }

  const review = await reviewPost([quote && `Quote: ${quote}`, body].filter(Boolean).join("\n\n"));
  if (review.verdict === "block") {
    return NextResponse.json(
      { error: review.reason || "This post breaks the community guidelines. Edit it and try again." },
      { status: 422 }
    );
  }

  const { data, error } = await supabase
    .from("book_thoughts")
    .insert({
      book_id: bookId,
      author_id: user.id,
      body,
      quote: quote || null,
      theme,
      mature: Boolean(b.mature) || review.verdict === "mature",
      spoiler: Boolean(b.spoiler),
      club_id: clubId,
    })
    .select("id")
    .single();

  if (error) return NextResponse.json({ error: "Couldn't post. Try again in a moment." }, { status: 400 });
  return NextResponse.json({ id: data.id, markedMature: review.verdict === "mature" });
}
