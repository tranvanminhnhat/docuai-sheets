import Link from "next/link";
import { FileSpreadsheet } from "lucide-react";

export const metadata = {
  title: "Privacy Policy | DocuAI",
  description: "How DocuAI handles uploaded invoices, Google Sheets access, and account data.",
};

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-[var(--bg)] px-4 py-12 text-[var(--text-primary)] sm:px-6">
      <div className="mx-auto max-w-2xl">
        <Link
          href="/login"
          className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
            <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <span className="text-[15px] font-medium tracking-tight text-[var(--text-primary)]">
            DocuAI
          </span>
        </Link>

        <h1 className="mt-8 text-2xl font-medium tracking-tight text-[var(--text-primary)]">
          Privacy Policy
        </h1>
        <p className="mt-2 text-xs text-[var(--text-muted)]">Last updated: December 22, 2026</p>

        <div className="mt-8 space-y-6 text-sm leading-6 text-[var(--text-secondary)]">
          <section>
            <h2 className="text-base font-medium text-[var(--text-primary)]">1. Data we process</h2>
            <p className="mt-2">
              When you upload an invoice or receipt, DocuAI sends the document to the Gemini API to extract structured fields (vendor, invoice number, dates, line items, tax, and totals). To let you cross-check extracted figures against the original document in your history, uploaded image and PDF files are stored in a private, account-isolated Supabase Storage bucket accessible only to your signed-in account via short-lived signed URLs.
            </p>
          </section>

          <section>
            <h2 className="text-base font-medium text-[var(--text-primary)]">2. Google account & Sheets access</h2>
            <p className="mt-2">
              DocuAI uses Google OAuth with the limited <code className="rounded bg-[var(--surface-raised)] px-1.5 py-0.5 font-mono text-xs text-[var(--text-primary)]">drive.file</code> scope. We can only create and update the specific spreadsheet created for your DocuAI account. We cannot read, modify, or delete any other files in your Google Drive. Your Google refresh token is encrypted with AES-256-GCM before storage.
            </p>
          </section>

          <section>
            <h2 className="text-base font-medium text-[var(--text-primary)]">3. Account isolation & security</h2>
            <p className="mt-2">
              All account records are protected with Supabase Authentication and PostgreSQL Row Level Security (RLS), ensuring each user can only access their own invoices and integration settings.
            </p>
          </section>

          <section>
            <h2 className="text-base font-medium text-[var(--text-primary)]">4. Deleting data & revoking access</h2>
            <p className="mt-2">
              You may revoke DocuAI&apos;s access to your Google account at any time from your Google Account security settings. To request deletion of your DocuAI account and extracted invoice records, contact support at <span className="text-[var(--text-primary)]">tranvanminhnhat99@gmail.com</span>.
            </p>
          </section>
        </div>

        <div className="mt-10 border-t border-[var(--border)] pt-6 text-xs text-[var(--text-muted)] flex items-center gap-4">
          <Link href="/terms" className="hover:text-[var(--text-primary)] underline-offset-4 hover:underline">
            Terms of Service
          </Link>
          <Link href="/login" className="hover:text-[var(--text-primary)] underline-offset-4 hover:underline">
            Back to sign in
          </Link>
        </div>
      </div>
    </main>
  );
}
