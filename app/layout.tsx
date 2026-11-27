import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "asobe在庫管理",
  description: "asobe(野溝)とシルク(上土)の品目を日付・カテゴリ別に管理",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja">
      <body className="antialiased">{children}<script defer src="/idle-session.js" /></body>
    </html>
  );
}
