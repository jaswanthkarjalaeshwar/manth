import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Libre_Caslon_Display } from "next/font/google";
import "./globals.css";

// Geist and Geist Mono (SIL Open Font License), self-hosted by next/font at build time.
const sans = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });
// Libre Caslon Display (SIL OFL): editorial display serif for headlines only.
const serif = Libre_Caslon_Display({ subsets: ["latin"], weight: "400", variable: "--font-serif", display: "swap" });

export const metadata: Metadata = {
  title: "manth",
  description: "Discover before you build. Evidence-first software discovery.",
};
export const viewport: Viewport = { themeColor: "#fbfbfd", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${serif.variable}`}>
      <body>{children}</body>
    </html>
  );
}
