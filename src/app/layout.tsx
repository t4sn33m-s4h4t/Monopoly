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
      <body>{children}</body>
    </html>
  );
}
