import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "localdev-agent",
  description: "A local coding agent with visible tool traces and human-approved edits.",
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
