import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata = {
  title: "DocuAI — Invoice Extraction & Google Sheets Sync",
  description:
    "Extract structured invoice and receipt data from PDFs and images, review line items, and export directly to Google Sheets.",
};

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-[var(--bg)] text-[var(--text-primary)] selection:bg-emerald-500/30 selection:text-white">
        {children}
      </body>
    </html>
  );
}
