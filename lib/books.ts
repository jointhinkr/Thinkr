// Shared types and server-side data helpers for the reader network.
import type { SupabaseClient } from "@supabase/supabase-js";

export const THEMES = [
  { id: "philosophy", label: "Philosophy" },
  { id: "fiction", label: "Fiction" },
  { id: "poetry", label: "Poetry" },
  { id: "spiritual", label: "Spiritual" },
  { id: "cultural", label: "Cultural" },
  { id: "history", label: "History" },
  { id: "science", label: "Science" },
  { id: "memoir", label: "Memoir" },
  { id: "politics", label: "Politics & society" },
  { id: "young-readers", label: "Kids & YA" },
  { id: "other", label: "Other" },
] as const;
export type ThemeId = (typeof THEMES)[number]["id"];
export const THEME_IDS = THEMES.map((t) => t.id) as readonly string[];
export const themeLabel = (id: string) => THEMES.find((t) => t.id === id)?.label ?? "Other";

export const SHELVES = [
  { id: "tbr", label: "To Be Read" },
  { id: "reading", label: "Reading" },
  { id: "read", label: "Read" },
] as const;
export type ShelfId = (typeof SHELVES)[number]["id"];

export type BookRow = { id: string; title: string; authors: string[]; cover_id: number | null; first_year: number | null };
export type Reader = { id: string; username: string; display_name: string | null; avatar_url: string | null };
export type Thought = {
  id: string;
  book_id: string;
  author_id: string;
  quote: string | null;
  body: string;
  theme: string;
  mature: boolean;
  spoiler: boolean;
  club_id: string | null;
  hidden: boolean;
  created_at: string;
  book: BookRow | null;
  author: Reader | null;
};

export type Viewer = { id: string; username: string; isMinor: boolean; isAdmin: boolean } | null;

export async function getViewer(supabase: SupabaseClient): Promise<Viewer> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from("profiles").select("username, is_minor, role").eq("id", user.id).maybeSingle();
  return {
    id: user.id,
    username: data?.username ?? "",
    isMinor: data?.is_minor ?? true,
    isAdmin: data?.role === "admin",
  };
}

export async function readerCards(supabase: SupabaseClient, ids: string[]): Promise<Map<string, Reader>> {
  const unique = [...new Set(ids)].filter(Boolean);
  const map = new Map<string, Reader>();
  if (!unique.length) return map;
  const { data } = await supabase.rpc("reader_cards", { ids: unique });
  (data as Reader[] | null)?.forEach((r) => map.set(r.id, r));
  return map;
}

type ThoughtFilter = { theme?: string; bookId?: string; authorId?: string; clubId?: string; limit?: number };

export async function getThoughts(supabase: SupabaseClient, f: ThoughtFilter = {}): Promise<Thought[]> {
  let q = supabase
    .from("book_thoughts")
    .select("id, book_id, author_id, quote, body, theme, mature, spoiler, club_id, hidden, created_at, book:books(id, title, authors, cover_id, first_year)")
    .order("created_at", { ascending: false })
    .limit(f.limit ?? 40);
  if (f.theme && THEME_IDS.includes(f.theme)) q = q.eq("theme", f.theme);
  if (f.bookId) q = q.eq("book_id", f.bookId);
  if (f.authorId) q = q.eq("author_id", f.authorId);
  if (f.clubId) q = q.eq("club_id", f.clubId);
  const { data, error } = await q;
  if (error || !data) return [];
  const rows = data as unknown as (Omit<Thought, "author" | "book"> & { book: BookRow | BookRow[] | null })[];
  const readers = await readerCards(supabase, rows.map((r) => r.author_id));
  return rows.map((r) => ({
    ...r,
    book: Array.isArray(r.book) ? r.book[0] ?? null : r.book,
    author: readers.get(r.author_id) ?? null,
  }));
}

export function timeAgo(iso: string): string {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60); if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60); if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24); if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
