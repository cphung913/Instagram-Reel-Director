import type { Metadata, Viewport } from "next";
import "@fontsource-variable/figtree/wght.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Reel Director", template: "%s · Reel Director" },
  description: "From a reel idea to a finished vertical video.",
};

export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#09090c" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
