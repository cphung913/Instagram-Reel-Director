import Link from "next/link";

export function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <header className="bar">
        <Link href="/" className="brand">
          Reel Director
        </Link>
        <nav aria-label="Main">
          <Link href="/reels">Reels</Link>
          <Link href="/ideas">Ideas</Link>
          <Link href="/profile">Profile</Link>
        </nav>
      </header>
      <main className="page">
        <h1>{title}</h1>
        {children}
      </main>
    </>
  );
}
