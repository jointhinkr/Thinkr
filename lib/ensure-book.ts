import type { SupabaseClient } from "@supabase/supabase-js";
import { getBook, WORK_ID } from "@/lib/openlibrary";

// Make sure a book exists in our table before anything points at it.
// Book details always come from Open Library on the server, never from the client.
export async function ensureBook(supabase: SupabaseClient, id: string): Promise<boolean> {
  if (!WORK_ID.test(id)) return false;
  const { data: existing } = await supabase.from("books").select("id").eq("id", id).maybeSingle();
  if (existing) return true;
  const book = await getBook(id);
  if (!book) return false;
  const { error } = await supabase.from("books").upsert(
    {
      id: book.id,
      title: book.title.slice(0, 300),
      authors: book.authors,
      cover_id: book.coverId,
      first_year: book.firstYear,
      subjects: book.subjects,
    },
    { onConflict: "id", ignoreDuplicates: true }
  );
  return !error;
}
