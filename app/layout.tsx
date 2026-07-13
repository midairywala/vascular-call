import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Vascular Call | Live On-Call Schedule",
  description: "See the current on-call vascular surgery resident and attending at a glance.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
    apple: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
