import Link from "next/link";
import { FileSpreadsheet } from "lucide-react";

export const metadata = {
  title: "Terms of Service | DocuAI",
  description: "Terms governing the use of DocuAI invoice extraction and Google Sheets export.",
};

export default function TermsPage() {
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
          Terms of Service
        </h1>
        <p className="mt-2 text-xs text-[var(--text-muted)]">Last updated: December 22, 2026</p>

        <div className="mt-8 space-y-6 text-sm leading-6 text-[var(--text-secondary)]">
          <section>
            <h2 className="text-base font-medium text-[var(--text-primary)]">1. Service scope</h2>
            <p className="mt-2">
              DocuAI extracts structured data from invoices and receipts you upload and exports reviewed records to a Google Sheet connected to your account.
            </p>
          </section>

          <section>
            <h2 className="text-base font-medium text-[var(--text-primary)]">2. Review responsibility</h2>
            <p className="mt-2">
              AI-extracted values may occasionally contain errors. You are responsible for reviewing amounts, dates, vendor names, and duplicate warnings before relying on exported records for accounting or tax filings.
            </p>
          </section>

          <section>
            <h2 className="text-base font-medium text-[var(--text-primary)]">3. Acceptable use</h2>
            <p className="mt-2">
              You agree to upload only documents you are authorized to process and not to abuse API limits or attempt to access other users&apos; accounts or data.
            </p>
          </section>

          <section>
            <h2 className="text-base font-medium text-[var(--text-primary)]">4. Availability & plans</h2>
            <p className="mt-2">
              DocuAI offers a free monthly quota along with optional higher-volume plans. Limits and features may be updated as the service evolves.
            </p>
          </section>
        </div>

        <div className="mt-10 border-t border-[var(--border)] pt-6 text-xs text-[var(--text-muted)] flex items-center gap-4">
          <Link href="/privacy" className="hover:text-[var(--text-primary)] underline-offset-4 hover:underline">
            Privacy Policy
          </Link>
          <Link href="/login" className="hover:text-[var(--text-primary)] underline-offset-4 hover:underline">
            Back to sign in
          </Link>
        </div>
      </div>
    </main>
  );
}
