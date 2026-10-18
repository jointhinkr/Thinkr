/* eslint-disable @next/next/no-img-element */
import { coverUrl } from "@/lib/openlibrary";

export default function BookCover({ coverId, title, size = "M" }: { coverId: number | null | undefined; title: string; size?: "S" | "M" | "L" }) {
  const src = coverUrl(coverId, size);
  if (!src) return <div className="cover blank" aria-hidden="true">{title}</div>;
  return <img className="cover" src={src} alt={`Cover of ${title}`} loading="lazy" />;
}
