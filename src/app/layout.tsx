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

const SITE = "https://unfold-ruddy.vercel.app";
const TITLE = "Unfold — Phone wallpaper to desktop wallpaper";
const DESCRIPTION =
  "Turn any phone wallpaper into a desktop wallpaper at your exact screen resolution — with the whole image kept — never cropped, never stretched.";
// A capture of the homepage hero. If the hero changes, retake it under a new file name: X keeps old pictures cached.
const PREVIEW = {
  url: "/og.jpg",
  width: 1200,
  height: 630,
  type: "image/jpeg",
  alt: "The Unfold homepage: “Your favourite wallpaper, unfolded for every screen.”",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/" },
  openGraph: { type: "website", siteName: "Unfold", url: "/", title: TITLE, description: DESCRIPTION, images: [PREVIEW] },
  twitter: { card: "summary_large_image", site: "@iwudesigns", creator: "@iwudesigns", title: TITLE, description: DESCRIPTION, images: [PREVIEW] },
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
