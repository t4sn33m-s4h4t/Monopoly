import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Monopoly Bangladesh — RichUp Board Game",
  description:
    "A RichUp-style Monopoly board game with places from all 8 divisions of Bangladesh. Default board: Dhaka.",
  metadataBase: new URL("https://monopoly-theta-nine.vercel.app"),
  openGraph: {
    title: "Monopoly Bangladesh — RichUp Board Game",
    description:
      "A RichUp-style Monopoly board game with places from all 8 divisions of Bangladesh. Default board: Dhaka.",
    url: "https://monopoly-theta-nine.vercel.app",
    siteName: "Monopoly Bangladesh",
    type: "website",
    images: [
      {
        url: "https://raw.githubusercontent.com/t4sn33m-s4h4t/Monopoly/main/screenshot.png",
        width: 1280,
        height: 800,
        alt: "Monopoly Bangladesh board game",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Monopoly Bangladesh — RichUp Board Game",
    description:
      "A RichUp-style Monopoly board game with places from all 8 divisions of Bangladesh. Default board: Dhaka.",
    images: ["https://raw.githubusercontent.com/t4sn33m-s4h4t/Monopoly/main/screenshot.png"],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Nunito:wght@400;600;700;800;900&display=swap"
          rel="stylesheet"
        />
        {/* Richup display font (Rebuild 19): Yanone Kaffeesatz for tile names / game-over text. */}
        <link
          href="https://fonts.googleapis.com/css2?family=Yanone+Kaffeesatz:wght@200;300;400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
