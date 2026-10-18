import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/books";
import SignOutButton from "@/components/sign-out-button";

export async function SiteHeader() {
  const supabase = await createClient();
  const viewer = await getViewer(supabase);
  return (
    <header className="site-header">
      <div className="wrap">
        <Link href="/" className="brand" aria-label="Thinkr home">thinkr<span>.</span></Link>
        <nav className="nav" aria-label="Main">
          <Link href="/">Thoughts</Link>
          <Link href="/books">Books</Link>
          <Link href="/clubs">Clubs</Link>
        </nav>
        <form action="/books" className="header-search" role="search">
          <input name="q" type="search" placeholder="Search any book or author" aria-label="Search books" />
        </form>
        <div className="header-me">
          {viewer ? (
            <>
              <Link href={`/u/${viewer.username}`} className="btn ghost sm">My shelves</Link>
              <SignOutButton />
            </>
          ) : (
            <>
              <Link href="/login" className="btn ghost sm">Sign in</Link>
              <Link href="/signup" className="btn stamp sm">Join</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap">
        <span>Thinkr · a social network for readers · ages 13 and up</span>
        <span className="row">
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/cookies">Cookies</Link>
          <span>Book data from <a href="https://openlibrary.org" target="_blank" rel="noopener">Open Library</a></span>
        </span>
      </div>
    </footer>
  );
}
