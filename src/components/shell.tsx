import Link from "next/link";
import { BrandMark } from "./brand-mark";
import { SaveBeforeLeaving } from "./save-before-leaving";
import { Tabs } from "./tabs";

export function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <header className="bar">
        <Link href="/" className="brand">
          <BrandMark />
          Reel Director
        </Link>
        <Tabs />
      </header>
      <main className="page">
        <h1>{title}</h1>
        {children}
        <SaveBeforeLeaving />
      </main>
    </>
  );
}
