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
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950 px-4 py-12 text-slate-100">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -left-32 top-[-10rem] h-[28rem] w-[28rem] rounded-full bg-indigo-600/20 blur-[120px]" />
        <div className="absolute -right-32 bottom-[-12rem] h-[30rem] w-[30rem] rounded-full bg-cyan-500/10 blur-[130px]" />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(148,163,184,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(148,163,184,0.035)_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:linear-gradient(to_bottom,black,transparent_80%)]" />
      </div>

      <div className="relative grid w-full max-w-5xl overflow-hidden rounded-[2rem] border border-slate-800 bg-slate-900/80 shadow-2xl shadow-black/40 backdrop-blur-xl md:grid-cols-[1.05fr_0.95fr]">
        <section className="hidden flex-col justify-between border-r border-slate-800 bg-gradient-to-br from-indigo-950/80 via-slate-900 to-slate-950 p-10 md:flex lg:p-12">
          <Link href="/login" className="flex w-fit items-center gap-3" aria-label="DocuAI sign in">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-cyan-400 text-lg font-black text-white shadow-lg shadow-indigo-500/20">D</span>
            <span className="text-lg font-bold tracking-tight text-white">DocuAI</span>
          </Link>
          <div className="max-w-md py-12">
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.22em] text-cyan-300">Document intelligence, simplified</p>
            <h1 className="text-4xl font-semibold leading-tight tracking-tight text-white lg:text-5xl">Your invoices, organized in moments.</h1>
            <p className="mt-5 max-w-sm text-sm leading-7 text-slate-300">Extract invoice details with AI, review every field, and send clean rows to your spreadsheet.</p>
            <div className="mt-9 flex items-center gap-3 text-xs text-slate-300">
              <span className="flex h-8 w-8 items-center justify-center rounded-full border border-emerald-400/20 bg-emerald-400/10 text-emerald-300">✓</span>
              Secure sign-in with Supabase Auth
            </div>
          </div>
          <p className="text-xs text-slate-500">Private workspace · Your documents are processed in memory</p>
        </section>

        <section className="p-6 sm:p-10 lg:p-12">
          <Link href="/login" className="mb-9 inline-flex items-center gap-2 md:hidden">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-400 font-black text-white">D</span>
            <span className="font-bold text-white">DocuAI</span>
          </Link>
          <div className="mb-8">
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-indigo-300">Welcome to DocuAI</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white">Sign in to your account</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">Continue to your invoice extraction workspace.</p>
          </div>

          {!configured && (
            <div role="status" className="mb-5 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm leading-6 text-amber-100">
              Authentication is not configured yet. Add your Supabase project URL and publishable key to <span className="font-mono">.env.local</span>, then restart the app.
            </div>
          )}

          <AuthForm configured={configured} />
          <p className="mt-8 text-center text-xs leading-5 text-slate-500">
            By continuing, you agree to use DocuAI only with documents you are authorized to process.
          </p>
        </section>
      </div>
    </main>
  );
}