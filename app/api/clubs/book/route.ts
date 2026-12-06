import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ensureBook } from "@/lib/ensure-book";

// A club owner sets the book their club is reading now.
export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const b = await req.json().catch(() => ({}));
  const clubId = String(b.clubId ?? "");
  const bookId = String(b.bookId ?? "");
  if (!(await ensureBook(supabase, bookId))) return NextResponse.json({ error: "We couldn't find that book." }, { status: 400 });

  const { error } = await supabase.rpc("set_club_book", { p_club: clubId, p_book: bookId });
  if (error) return NextResponse.json({ error: "Only the club's owner can set its book." }, { status: 403 });
  return NextResponse.json({ ok: true });
}
