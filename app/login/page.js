import Link from "next/link";
import { FileSpreadsheet } from "lucide-react";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import AuthForm from "./form";

export const metadata = {
  title: "Sign in | DocuAI",
  description: "Sign in to DocuAI to extract invoice data and sync it to Google Sheets.",
};

export default function LoginPage() {
  const configured = isSupabaseConfigured();

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--bg)] px-4 py-8 text-[var(--text-primary)]">
      <section
        className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8"
        aria-labelledby="login-title"
      >
        <Link
          href="/login"
          className="inline-flex items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          aria-label="DocuAI sign in"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
            <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />
          </span>
          <span className="text-[15px] font-medium tracking-tight text-[var(--text-primary)]">
            DocuAI
          </span>
        </Link>

        <div className="mb-7 mt-8">
          <h1
            id="login-title"
            className="text-2xl font-medium tracking-tight text-[var(--text-primary)]"
          >
            Sign in to your account
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            Extract invoices and sync rows to Google Sheets
          </p>
        </div>

        {!configured && (
          <div
            role="status"
            className="mb-5 rounded-lg border border-[var(--warn-border)] bg-[var(--warn-soft)] p-3 text-sm text-[var(--warn-text)]"
          >
            Authentication is not configured. Add the Supabase environment variables and restart the app.
          </div>
        )}

        <h2 className="sr-only">Account credentials</h2>
        <AuthForm configured={configured} />

        <div className="mt-6 flex items-center justify-center gap-4 border-t border-[var(--border)] pt-4 text-xs text-[var(--text-muted)]">
          <Link href="/privacy" className="hover:text-[var(--text-primary)] underline-offset-4 hover:underline">
            Privacy
          </Link>
          <Link href="/terms" className="hover:text-[var(--text-primary)] underline-offset-4 hover:underline">
            Terms
          </Link>
        </div>
      </section>
    </main>
  );
}
