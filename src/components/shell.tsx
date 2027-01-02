import Link from "next/link";
import { BrandMark } from "./brand-mark";
import { SaveBeforeLeaving } from "./save-before-leaving";
import { StillWorking } from "./still-working";
import { Tabs } from "./tabs";
import { UploadsElsewhere } from "./uploads-elsewhere";

type Props = {
  title: string;
  /** Whether Gemini or Instagram is busy for this user, see `isWorking`. */
  working: boolean;
  children: React.ReactNode;
};

export function Shell({ title, working, children }: Props) {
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
        <StillWorking working={working} />
        <UploadsElsewhere />
        {children}
        <SaveBeforeLeaving />
      </main>
    </>
  );
}
