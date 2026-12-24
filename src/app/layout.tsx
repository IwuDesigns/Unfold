import { Analytics } from "@vercel/analytics/next";
import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });
const instrument = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-instrument",
});

export const metadata: Metadata = {
  title: "Unfold — Phone wallpaper to desktop wallpaper",
  description:
    "Turn any phone wallpaper into a desktop wallpaper at your exact screen resolution — with the whole image kept — never cropped, never stretched.",
};

export const viewport: Viewport = { themeColor: "#09090a" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable} ${instrument.variable}`}>
      <body className="min-h-dvh bg-ink-950 font-sans antialiased">
        {children}
        {/* Visitor counts, on the live site only. Pictures are never part of it. */}
        {process.env.VERCEL && <Analytics />}
      </body>
    </html>
  );
}
