import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Monopoly Bangladesh — RichUp Board Game",
  description:
    "A RichUp-style Monopoly board game with places from all 8 divisions of Bangladesh. Default board: Dhaka.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
