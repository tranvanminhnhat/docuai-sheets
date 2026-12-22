import Link from "next/link";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import AuthForm from "./form";

export const metadata = {
  title: "Sign in | DocuAI",
  description: "Sign in to DocuAI to extract invoice data and sync it to Google Sheets.",
};

export default function LoginPage() {
  const configured = isSupabaseConfigured();

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-8 text-slate-100">
      <section className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl shadow-black/30 sm:p-8" aria-labelledby="login-title">
        <Link href="/login" className="inline-flex items-center gap-2" aria-label="DocuAI sign in">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-500 font-bold text-white">D</span>
          <span className="font-bold text-white">DocuAI</span>
        </Link>

        <div className="mb-7 mt-8">
          <h1 id="login-title" className="text-2xl font-semibold tracking-tight text-white">Sign in to your account</h1>
        </div>

        {!configured && (
          <div role="status" className="mb-5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-100">
            Authentication is not configured. Add the Supabase environment variables and restart the app.
          </div>
        )}

        <h2 className="sr-only">Account credentials</h2>
        <AuthForm configured={configured} />
      </section>
    </main>
  );
}