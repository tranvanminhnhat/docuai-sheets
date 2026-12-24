import Link from "next/link";
import {
  FileSpreadsheet,
  ArrowRight,
  ShieldCheck,
  CopyCheck,
  FileSearch,
  Check,
} from "lucide-react";

export const metadata = {
  title: "DocuAI — Automate Invoices to Google Sheets",
  description:
    "Upload invoice PDFs and receipt photos, review extracted line items side-by-side, catch duplicates, and append clean rows to Google Sheets. Free for 30 invoices/month.",
};

const FEATURES = [
  {
    icon: FileSearch,
    title: "Extract & cross-check",
    description:
      "AI pulls vendor, invoice #, date, line items, tax, and totals. Compare every figure side-by-side with your privately stored original file.",
  },
  {
    icon: CopyCheck,
    title: "2-layer duplicate guard",
    description:
      "Automatically skips identical files via SHA-256 hash and warns on matching vendor, invoice number, and total before rows reach your Sheet.",
  },
  {
    icon: ShieldCheck,
    title: "Limited drive.file privacy",
    description:
      "One-time Google OAuth scoped only to the spreadsheet DocuAI creates. Your other Drive files stay private, and tokens are encrypted with AES-256-GCM.",
  },
];

const PLANS = [
  {
    name: "Free",
    price: "$0",
    quota: "30 invoices / month",
    batch: "Batch upload up to 5 files",
    highlight: false,
  },
  {
    name: "Starter",
    price: "$9",
    quota: "300 invoices / month",
    batch: "Batch upload up to 50 files",
    highlight: true,
  },
  {
    name: "Business",
    price: "$29",
    quota: "1,500 invoices / month",
    batch: "Batch upload up to 200 files",
    highlight: false,
  },
];

export default function WelcomePage() {
  return (
    <div
      className="relative min-h-screen overflow-x-clip text-[#0f2428]"
      style={{
        background:
          "radial-gradient(640px 520px at 8% 92%, rgba(167, 235, 212, 0.42), rgba(167, 235, 212, 0) 68%), radial-gradient(600px 520px at 95% 16%, rgba(203, 216, 248, 0.46), rgba(203, 216, 248, 0) 68%), linear-gradient(128deg, #f3faf8 0%, #fbfffe 50%, #f2f5fc 100%)",
      }}
    >
      {/* Subtle hairline decorative rings matching video identity */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed -right-36 -top-48 h-[560px] w-[560px] rounded-full border border-[#6e8cb4]/15"
      >
        <div className="absolute inset-11 rounded-full border border-[#6e8cb4]/10" />
        <div className="absolute inset-24 rounded-full border border-[#6e8cb4]/[0.07]" />
      </div>

      {/* Header */}
      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 py-6 sm:px-8">
        <Link href="/" className="inline-flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0d6e58] text-white shadow-sm shadow-[#0d6e58]/25">
            <FileSpreadsheet className="h-4.5 w-4.5" strokeWidth={2} />
          </span>
          <span className="text-lg font-bold tracking-tight text-[#0f2428]">
            DocuAI
          </span>
        </Link>

        <nav className="flex items-center gap-4">
          <Link
            href="/login"
            className="text-sm font-medium text-[#4b6268] transition-colors hover:text-[#0f2428]"
          >
            Sign in
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0d6e58] px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-[#0d6e58]/20 transition-colors hover:bg-[#0a5a48]"
          >
            <span>Try Free</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={2} />
          </Link>
        </nav>
      </header>

      {/* Hero */}
      <main className="relative z-10 mx-auto max-w-6xl px-5 pb-20 pt-8 sm:px-8 sm:pt-12">
        <section className="grid grid-cols-1 items-center gap-12 lg:grid-cols-12 lg:gap-10">
          <div className="lg:col-span-5">
            <span className="inline-flex items-center rounded-full bg-[#d3f1e7] px-3.5 py-1.5 text-xs font-bold uppercase tracking-wider text-[#0b6651]">
              Free: 30 invoices / month
            </span>

            <h1 className="mt-5 text-4xl font-extrabold leading-[1.08] tracking-tight text-[#0f2428] sm:text-5xl">
              Automate invoices to{" "}
              <span className="text-[#0d6e58]">Google Sheets.</span>
            </h1>

            <p className="mt-5 text-base leading-relaxed text-[#4f666c] sm:text-[17px]">
              Stop typing PDFs and receipt photos by hand. Drop single files or
              batches, review extracted totals beside the original invoice,
              catch duplicates, and append clean rows in one click.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link
                href="/login"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#0d6e58] px-6 text-sm font-semibold text-white shadow-md shadow-[#0d6e58]/20 transition-colors hover:bg-[#0a5a48]"
              >
                <span>Try Free with Google</span>
                <ArrowRight className="h-4 w-4" strokeWidth={2} />
              </Link>
              <a
                href="#pricing"
                className="inline-flex min-h-12 items-center justify-center rounded-xl border border-[#0d6e58]/20 bg-white/80 px-5 text-sm font-semibold text-[#0f2428] transition-colors hover:border-[#0d6e58]/40 hover:bg-white"
              >
                View plans
              </a>
            </div>

            <p className="mt-4 text-xs font-medium text-[#5c7379]">
              No credit card required · Limited Google{" "}
              <code className="rounded bg-[#d3f1e7]/70 px-1 py-0.5 font-mono text-[11px] text-[#0b6651]">
                drive.file
              </code>{" "}
              scope
            </p>

            {/* Signature 3-step indicator matching video */}
            <div className="mt-10 grid grid-cols-3 gap-4 max-w-sm">
              {["01 Upload", "02 Review", "03 Export"].map((label) => (
                <div key={label} className="flex flex-col gap-2">
                  <span className="h-1 rounded-full bg-[#0d6e58]" />
                  <span className="text-xs font-bold text-[#0d6e58]">
                    {label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Demo Video Card */}
          <div className="lg:col-span-7">
            <div className="rounded-3xl border border-[#0d6e58]/15 bg-white p-3.5 shadow-[0_24px_60px_rgba(13,52,46,0.12)] sm:p-4">
              <div className="mb-3 flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#0d6e58] text-white">
                    <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={2} />
                  </span>
                  <span className="text-sm font-bold text-[#0f2428]">
                    DocuAI Live Demo
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#c5d1d4]" />
                  <span className="h-2 w-2 rounded-full bg-[#c5d1d4]" />
                </div>
              </div>

              <div className="overflow-hidden rounded-2xl border border-[#0f2428]/10 bg-[#0c0d0e]">
                <video
                  src="/docuai-demo.mp4"
                  poster="/docuai-poster.png"
                  controls
                  playsInline
                  preload="metadata"
                  className="aspect-video w-full object-cover"
                >
                  Your browser does not support video playback.
                </video>
              </div>

              <div className="mt-3 flex items-center justify-between px-1">
                <span className="border-b-2 border-[#0d6e58] pb-0.5 text-xs font-semibold text-[#0f2428]">
                  docuai-sheets.vercel.app
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#d8f2e8] px-3 py-1 text-xs font-bold text-[#0b6651]">
                  <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                  35-sec walkthrough
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Feature Cards */}
        <section className="mt-20 grid grid-cols-1 gap-5 md:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, description }) => (
            <div
              key={title}
              className="rounded-2xl border border-[#0d6e58]/12 bg-white/85 p-6 shadow-[0_10px_30px_rgba(13,52,46,0.05)] backdrop-blur-sm"
            >
              <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#d3f1e7] text-[#0d6e58]">
                <Icon className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <h2 className="mt-4 text-base font-bold text-[#0f2428]">
                {title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#4f666c]">
                {description}
              </p>
            </div>
          ))}
        </section>

        {/* Simple Pricing */}
        <section id="pricing" className="mt-20">
          <div className="text-center">
            <h2 className="text-2xl font-extrabold tracking-tight text-[#0f2428] sm:text-3xl">
              Start free. Upgrade only when you grow.
            </h2>
            <p className="mt-2 text-sm text-[#556c72]">
              Every account starts with 30 free invoices per month — no credit
              card needed.
            </p>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
            {PLANS.map((plan) => (
              <div
                key={plan.name}
                className={`flex flex-col justify-between rounded-2xl border bg-white p-6 ${
                  plan.highlight
                    ? "border-[#0d6e58] shadow-[0_16px_40px_rgba(13,110,88,0.12)]"
                    : "border-[#0d6e58]/12 shadow-[0_10px_28px_rgba(13,52,46,0.04)]"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-bold text-[#0f2428]">
                      {plan.name}
                    </h3>
                    {plan.highlight && (
                      <span className="rounded-full bg-[#d3f1e7] px-2.5 py-0.5 text-[11px] font-bold text-[#0b6651]">
                        Most popular
                      </span>
                    )}
                  </div>
                  <div className="mt-3 flex items-baseline gap-1">
                    <span className="text-3xl font-extrabold tracking-tight text-[#0f2428]">
                      {plan.price}
                    </span>
                    <span className="text-sm text-[#5c7379]">/ month</span>
                  </div>
                  <ul className="mt-5 space-y-2.5 text-sm text-[#3f555b]">
                    <li className="flex items-center gap-2">
                      <Check
                        className="h-4 w-4 shrink-0 text-[#0d6e58]"
                        strokeWidth={2.5}
                      />
                      <span>{plan.quota}</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check
                        className="h-4 w-4 shrink-0 text-[#0d6e58]"
                        strokeWidth={2.5}
                      />
                      <span>{plan.batch}</span>
                    </li>
                    <li className="flex items-center gap-2">
                      <Check
                        className="h-4 w-4 shrink-0 text-[#0d6e58]"
                        strokeWidth={2.5}
                      />
                      <span>Google Sheets sync & duplicate guard</span>
                    </li>
                  </ul>
                </div>

                <Link
                  href="/login"
                  className={`mt-6 inline-flex min-h-10 items-center justify-center rounded-lg px-4 text-sm font-semibold transition-colors ${
                    plan.highlight
                      ? "bg-[#0d6e58] text-white hover:bg-[#0a5a48]"
                      : "border border-[#0d6e58]/20 bg-[#f4fbf9] text-[#0f2428] hover:border-[#0d6e58]/40"
                  }`}
                >
                  {plan.name === "Free" ? "Start free" : `Request ${plan.name}`}
                </Link>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="relative z-10 border-t border-[#0d6e58]/10 bg-white/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-6 text-xs text-[#556c72] sm:px-8">
          <span>DocuAI · Built for small businesses & bookkeepers</span>
          <div className="flex items-center gap-5">
            <Link href="/privacy" className="hover:text-[#0f2428]">
              Privacy Policy
            </Link>
            <Link href="/terms" className="hover:text-[#0f2428]">
              Terms of Service
            </Link>
            <Link href="/login" className="font-semibold text-[#0d6e58] hover:underline">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
