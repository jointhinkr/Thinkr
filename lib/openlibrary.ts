// Open Library: the free, open catalog we use to find any book.
// https://openlibrary.org/developers/api

const OL = "https://openlibrary.org";
const FIELDS = [
  "key", "title", "author_name", "cover_i", "first_publish_year", "subject",
  "ebook_access", "id_project_gutenberg", "id_standard_ebooks", "language",
].join(",");

export type OLDoc = {
  key: string; // "/works/OL45883W"
  title: string;
  author_name?: string[];
  cover_i?: number;
  first_publish_year?: number;
  subject?: string[];
  ebook_access?: "public" | "borrowable" | "printdisabled" | "no_ebook" | string;
  id_project_gutenberg?: string[];
  id_standard_ebooks?: string[];
  language?: string[];
};

export type BookSummary = {
  id: string; // "OL45883W"
  title: string;
  authors: string[];
  coverId: number | null;
  firstYear: number | null;
  subjects: string[];
};

export type BookDetail = BookSummary & {
  description: string | null;
  links: FreeLink[];
};

export type FreeLink = { label: string; source: string; href: string; kind: "read" | "borrow" | "find" };

export const WORK_ID = /^OL[0-9]+W$/;

export function workId(key: string): string {
  return key.replace("/works/", "");
}

export function coverUrl(coverId: number | null | undefined, size: "S" | "M" | "L" = "M"): string | null {
  return coverId ? `https://covers.openlibrary.org/b/id/${coverId}-${size}.jpg` : null;
}

function summary(d: OLDoc): BookSummary {
  return {
    id: workId(d.key),
    title: d.title,
    authors: (d.author_name ?? []).slice(0, 4),
    coverId: d.cover_i ?? null,
    firstYear: d.first_publish_year ?? null,
    subjects: (d.subject ?? []).slice(0, 12),
  };
}

export function freeLinks(d: Pick<OLDoc, "key" | "title" | "author_name" | "ebook_access" | "id_project_gutenberg" | "id_standard_ebooks">): FreeLink[] {
  const links: FreeLink[] = [];
  const se = d.id_standard_ebooks?.[0];
  if (se) links.push({ label: "Read free", source: "Standard Ebooks", href: `https://standardebooks.org/ebooks/${se}`, kind: "read" });
  const pg = d.id_project_gutenberg?.[0];
  if (pg) links.push({ label: "Read free", source: "Project Gutenberg", href: `https://www.gutenberg.org/ebooks/${encodeURIComponent(pg)}`, kind: "read" });
  if (d.ebook_access === "public") links.push({ label: "Read free", source: "Open Library", href: `${OL}${d.key}`, kind: "read" });
  else if (d.ebook_access === "borrowable") links.push({ label: "Borrow free", source: "Open Library", href: `${OL}${d.key}`, kind: "borrow" });
  const q = [d.title, d.author_name?.[0]].filter(Boolean).join(" ");
  links.push({ label: "Find at a library near you", source: "WorldCat", href: `https://search.worldcat.org/search?q=${encodeURIComponent(q)}`, kind: "find" });
  return links;
}

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Thinkr (thinkr.social) book discussion app" },
      next: { revalidate: 60 * 60 * 24 },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function searchBooks(q: string, limit = 24): Promise<BookSummary[]> {
  const term = q.trim().slice(0, 120);
  if (!term) return [];
  const data = await getJson<{ docs: OLDoc[] }>(
    `${OL}/search.json?q=${encodeURIComponent(term)}&fields=${FIELDS}&limit=${limit}`
  );
  return (data?.docs ?? []).filter((d) => d.key?.startsWith("/works/") && d.title).map(summary);
}

type OLWork = {
  title?: string;
  covers?: number[];
  subjects?: string[];
  first_publish_date?: string;
  description?: string | { value?: string };
  authors?: { author?: { key?: string } }[];
};

export async function getBook(id: string): Promise<BookDetail | null> {
  if (!WORK_ID.test(id)) return null;
  const [work, found] = await Promise.all([
    getJson<OLWork>(`${OL}/works/${id}.json`),
    getJson<{ docs: OLDoc[] }>(`${OL}/search.json?q=${encodeURIComponent(`key:/works/${id}`)}&fields=${FIELDS}&limit=1`),
  ]);
  const doc = found?.docs?.find((d) => d.key === `/works/${id}`);
  if (!work && !doc) return null;

  let authors = doc?.author_name ?? [];
  if (!authors.length && work?.authors?.length) {
    const names = await Promise.all(
      work.authors.slice(0, 4).map(async (a) => {
        const key = a.author?.key;
        if (!key) return null;
        const au = await getJson<{ name?: string }>(`${OL}${key}.json`);
        return au?.name ?? null;
      })
    );
    authors = names.filter((n): n is string => !!n);
  }

  const raw = typeof work?.description === "string" ? work.description : work?.description?.value;
  const description = raw ? raw.replace(/\r/g, "").split(/\n-{3,}|\n\[source\]|\(\[source\]/i)[0].trim().slice(0, 1600) : null;
  const title = doc?.title ?? work?.title ?? "Untitled";
  const yearFromWork = work?.first_publish_date?.match(/\d{4}/)?.[0];

  return {
    id,
    title,
    authors: authors.slice(0, 4),
    coverId: doc?.cover_i ?? work?.covers?.find((c) => c > 0) ?? null,
    firstYear: doc?.first_publish_year ?? (yearFromWork ? Number(yearFromWork) : null),
    subjects: (doc?.subject ?? work?.subjects ?? []).slice(0, 12),
    description,
    links: freeLinks({
      key: `/works/${id}`,
      title,
      author_name: authors,
      ebook_access: doc?.ebook_access,
      id_project_gutenberg: doc?.id_project_gutenberg,
      id_standard_ebooks: doc?.id_standard_ebooks,
    }),
  };
}
