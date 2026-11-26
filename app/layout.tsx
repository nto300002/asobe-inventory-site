import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "asobe在庫管理",
  description: "asobeとシルクの品目を日付・カテゴリ別に管理",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja">
      <body className="antialiased">{children}</body>
    </html>
  );
}
