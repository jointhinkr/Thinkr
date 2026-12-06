import Link from "next/link";

export default function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ minHeight: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", padding: "40px 20px" }}>
      <div className="stack" style={{ width: "100%", maxWidth: 400, gap: 20 }}>
        <Link href="/" className="brand" style={{ fontSize: 32 }}>thinkr<span>.</span></Link>
        {children}
      </div>
    </div>
  );
}
