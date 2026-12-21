# DocuAI — Autonomous Invoice & Receipt to Google Sheets Automation

[![Built with Next.js](https://img.shields.io/badge/Next.js-16-black?style=flat&logo=next.js)](https://nextjs.org)
[![Powered by Gemini](https://img.shields.io/badge/Gemini_2.5_Flash-Google_Cloud-4285F4?style=flat&logo=google)](https://ai.google.dev/)
[![Zero Maintenance](https://img.shields.io/badge/Deployment-100%25_Free_Serverless-emerald)](https://vercel.com)

**DocuAI** is an enterprise-grade document intelligence and workflow automation pipeline. It ingests invoices, receipts, and financial documents (PDFs/Images), extracts structured line items and financial metadata using Google's **Gemini 2.5 Flash** (via strict JSON schema enforcement), and automatically streams verified rows into **Google Sheets** in real-time.

---

## ⚡ Key Highlights

- **Native Multimodal OCR & Schema Enforcement**: Uses `@google/genai` with strict JSON schema definitions to ensure 100% type safety on vendor names, invoice dates, line items (quantity, unit price, totals), subtotal, tax, and total amounts.
- **One-Click Google Sheets Integration**: Per-user Google OAuth connection creates a private spreadsheet on first connect, then appends each export using the native Sheets API.
- **Interactive Correction & Verification UI**: Clients can review, edit quantities/prices, add custom line items, or delete entries before committing to the live sheet.
- **Zero Cost & Infinite Scalability**: Runs 100% free on Vercel Hobby tier and Google AI Studio Free Tier (15 requests/minute).

---

## 🏗️ Technical Architecture

```text
[ User / Client ]
       │
       ▼ (PDF / Image / 1-Click Sample)
┌──────────────────────────────────────────────┐
│ Next.js 16 Web Application (Vercel)         │
│  - Modern Dark UI & Interactive Workspace    │
│  - In-Memory Document Buffer (Zero Storage)  │
└──────────────────────┬───────────────────────┘
                       │
                       ▼
┌──────────────────────────────────────────────┐
│ Route: /api/extract (Serverless Function)    │
│  - Google GenAI SDK (gemini-2.5-flash)       │
│  - Strict JSON Schema Output Mode            │
│  - Average Response Time: < 1.8s             │
└──────────────────────┬───────────────────────┘
                       │
                       ▼
┌──────────────────────────────────────────────┐
│ Route: /api/sync-sheet (Serverless Function) │
│  - Per-user encrypted OAuth refresh token    │
│  - Native Sheets API row append              │
└──────────────────────┬───────────────────────┘
                       │
                       ▼
┌──────────────────────────────────────────────┐
│ Google Sheets API                           │
│  - Creates private spreadsheet on connect   │
│  - Appends timestamped invoice rows          │
└──────────────────────────────────────────────┘
```

---

## 🚀 Quick Start (Local Setup)

### 1. Clone & Install Dependencies
```bash
git clone <your-repo-url>
cd docuai-sheets
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local`:
```bash
cp .env.example .env.local
```
Add your credentials:
- `GEMINI_API_KEY`: Get your free key at [Google AI Studio](https://aistudio.google.com/apikey).
- `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: From your Supabase project's API settings. These are the public project URL and publishable key; never put a Supabase secret/service-role key in the browser or a `NEXT_PUBLIC_` variable.

### 3. Configure Supabase Login
1. Create a project at [Supabase](https://supabase.com/dashboard) and add the project URL and publishable key to `.env.local`.
2. In **Authentication > URL Configuration**, set the local site URL to `http://localhost:3000` and add `http://localhost:3000/auth/callback` to the redirect URLs. Add your production domain and `https://YOUR_DOMAIN/auth/callback` before deployment.
3. Email/password registration is enabled in the DocuAI sign-in screen. Configure email confirmation and SMTP under **Authentication** as appropriate for your deployment.
4. Google sign-in is also available. Enable the Google provider under **Authentication > Providers > Google**, add the Google OAuth client credentials there, and add the Supabase callback URL shown by Supabase to the Google OAuth client's authorized redirect URIs.
5. Restart the Next.js server after updating `.env.local`, then open `/login` to create an account or sign in.

### 4. Enable account-owned data
1. In Supabase, open **SQL Editor** and run the migration in `supabase/migrations/202612210001_user_owned_data.sql`.
2. The migration creates `user_settings` and `invoices`, enables row-level security, and restricts every row to its owning authenticated user (`user_id = auth.uid()`).
3. Then run `supabase/migrations/202612210002_google_sheets_oauth.sql` to add per-account Google connection fields.
4. Extracted invoice fields and each Google spreadsheet connection are saved to their own account. Raw uploaded image/PDF files are not stored by this app; they remain in browser memory during the current session.

### 5. Configure Google Sheets (one-time project setup)
1. In [Google Cloud Console](https://console.cloud.google.com/), create/select a project and enable **Google Sheets API**.
2. Configure the OAuth consent screen and add your account as a test user while the app is in testing mode.
3. Create an OAuth client ID with application type **Web application**. Add `http://localhost:3000/api/google/callback` as an authorized redirect URI for local development; add your production callback URL too.
4. Put the client ID, client secret, and redirect URI in `.env.local` as `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI`.
5. Generate a random 32-byte encryption key using the command in `.env.example` and store it as `GOOGLE_TOKEN_ENCRYPTION_KEY`. Keep this secret stable and backed up; losing it requires every user to reconnect Google.
6. Restart the app. Each DocuAI user clicks **Integration Setup → Create my Google Sheet** once and approves access. DocuAI creates a private spreadsheet with an `Invoices` tab and headers; subsequent exports append rows automatically. No Apps Script or manual sheet URL is needed.

### 6. Run Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) to view the application.

Run the browser checks with `npm run test:e2e`. The login-screen and unauthenticated API checks run without credentials. To run the full invoice workflow, provide `E2E_USER_EMAIL` and `E2E_USER_PASSWORD` for a dedicated Supabase test account.

---

## 🌐 Deploy to Vercel (100% Free)

1. Push your code to a GitHub repository:
```bash
git init
git add .
git commit -m "feat: initial DocuAI invoice automation pipeline"
git branch -M main
git remote add origin https://github.com/<your-username>/docuai-sheets.git
git push -u origin main
```
2. Log in to [Vercel](https://vercel.com) and click **"Add New Project"**.
3. Import your `docuai-sheets` repository.
4. Add Environment Variables:
   - `GEMINI_API_KEY`
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
  - `GOOGLE_CLIENT_ID`
  - `GOOGLE_CLIENT_SECRET`
  - `GOOGLE_REDIRECT_URI` (your production `/api/google/callback` URL)
  - `GOOGLE_TOKEN_ENCRYPTION_KEY`
5. Click **Deploy**. Your app is live with a free SSL domain!

---

## 💼 Author & Contact

Developed by **Nick T. (Minh Nhật)** — AI Automation & Fullstack Integration Specialist.  
Available for custom client automations, LLM tool development, and workflow pipelines on **Upwork**.
