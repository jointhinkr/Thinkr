import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ensureBook } from "@/lib/ensure-book";

const SHELVES = ["tbr", "reading", "read"];

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to keep shelves." }, { status: 401 });

  const b = await req.json().catch(() => ({}));
  const bookId = String(b.bookId ?? "");
  const shelf = b.shelf === null ? null : String(b.shelf ?? "");

  if (shelf === null) {
    await supabase.from("book_shelves").delete().eq("user_id", user.id).eq("book_id", bookId);
    return NextResponse.json({ shelf: null });
  }
  if (!SHELVES.includes(shelf)) return NextResponse.json({ error: "Unknown shelf." }, { status: 400 });
  if (!(await ensureBook(supabase, bookId))) {
    return NextResponse.json({ error: "We couldn't find that book." }, { status: 400 });
  }
  const { error } = await supabase
    .from("book_shelves")
    .upsert({ user_id: user.id, book_id: bookId, shelf, added_at: new Date().toISOString() }, { onConflict: "user_id,book_id" });
  if (error) return NextResponse.json({ error: "Couldn't save. Try again." }, { status: 400 });
  return NextResponse.json({ shelf });
}
