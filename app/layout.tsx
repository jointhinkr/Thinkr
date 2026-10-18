import type { Metadata } from "next";
import "./globals.css";
import CookieConsent from "@/components/cookie-consent";

export const metadata: Metadata = {
  metadataBase: new URL("https://thinkr.social"),
  title: { default: "Thinkr · a social network for readers", template: "%s · Thinkr" },
  description:
    "Share what books make you think, find free ways to read them, and start a book club with readers anywhere. Philosophy, poetry, scripture, history, and novels from every culture.",
  openGraph: {
    title: "Thinkr · a social network for readers",
    description:
      "Share what books make you think, find free ways to read them, and read together in book clubs.",
    url: "https://thinkr.social",
    siteName: "Thinkr",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Thinkr · a social network for readers",
    description: "Share what books make you think, and find free ways to read them.",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full flex flex-col">
        {children}
        <CookieConsent />
      </body>
    </html>
  );
}
