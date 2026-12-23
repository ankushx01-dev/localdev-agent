import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "localdev-agent — Local Coding Agent",
  description:
    "A privacy-first, framework-free local coding agent with live tool traces and human-in-the-loop diff approval.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased">{children}</body>
    </html>
  );
}
