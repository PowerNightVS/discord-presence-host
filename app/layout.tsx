import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Discord Presence Host",
  description: "Private presence host",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#0b0c0f", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-dvh text-sm">{children}</body>
    </html>
  );
}
