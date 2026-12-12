import { IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import { getT } from "@/i18n/server";
import "./globals.css";

// next/font downloads the fonts at build time and serves them from our own
// domain: no request to Google from the visitor's browser.
const plexSans = IBM_Plex_Sans({
  variable: "--font-plex-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-plex-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

// Every page depends on the visitor (language cookie, session), so the root
// layout renders per request instead of being prerendered as a static shell.
export const instant = false;

export async function generateMetadata() {
  const { t } = await getT();
  return { title: t("meta.title"), description: t("meta.description") };
}

export default async function RootLayout({ children }) {
  const { locale } = await getT();
  return (
    <html lang={locale} className={`${plexSans.variable} ${plexMono.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}
