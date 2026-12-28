import type { Metadata, Viewport } from "next";
import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Reel Director", template: "%s · Reel Director" },
  description: "From a reel idea to a finished vertical video.",
};

export const viewport: Viewport = { themeColor: "#f4f5f1" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
