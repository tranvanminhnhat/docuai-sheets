import { randomUUID } from "node:crypto";
import { GoogleGenAI, Type } from "@google/genai";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { buildDuplicateKey, computeFileHash } from "@/lib/invoice-duplicates";
import {
  canExtractInvoice,
  getCurrentPeriodMonth,
  getPlanConfig,
} from "@/lib/plans";

const DEFAULT_GEMINI_MODELS = [
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
  "gemini-flash-latest",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.5-flash",
];

const LAST_WORKING_MODEL_TTL_MS = 5 * 60 * 1000;
const MODEL_TIMEOUT_MS = 10000;
const MAX_RATE_LIMIT_ATTEMPTS = 2;

let lastWorkingModelCache = null;

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function getGeminiModels() {
  const configured = process.env.GEMINI_MODEL?.trim();
  const candidates = configured
    ? [configured, ...DEFAULT_GEMINI_MODELS]
    : DEFAULT_GEMINI_MODELS;
  return [...new Set(candidates.filter(Boolean))];
}

function getCachedWorkingModel() {
  if (!lastWorkingModelCache) return null;
  if (Date.now() - lastWorkingModelCache.updatedAt > LAST_WORKING_MODEL_TTL_MS) {
    lastWorkingModelCache = null;
    return null;
  }
  return lastWorkingModelCache.model;
}

function isTransientError(message) {
  const normalized = message.toLowerCase();
  return (
    normalized.includes("429") ||
    normalized.includes("503") ||
    normalized.includes("unavailable") ||
    normalized.includes("not_found") ||
    normalized.includes("404") ||
    normalized.includes("high demand") ||
    normalized.includes("overloaded") ||
    normalized.includes("timeout") ||
    normalized.includes("timed out") ||
    normalized.includes("aborted")
  );
}

function isRateLimitError(message) {
  const normalized = message.toLowerCase();
  return normalized.includes("429") || normalized.includes("resource_exhausted");
}

function cleanExtractedText(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  const normalized = trimmed.toLowerCase();
  if (
    normalized === "null" ||
    normalized === "undefined" ||
    normalized === "none" ||
    normalized === "n/a"
  ) {
    return "";
  }
  return trimmed;
}

async function generateInvoiceData(ai, cleanBase64, mimeType) {
  let lastError = null;
  const defaultModels = getGeminiModels();
  const cachedModel = getCachedWorkingModel();
  const models = cachedModel
    ? [cachedModel, ...defaultModels.filter((model) => model !== cachedModel)]
    : defaultModels;

  for (const model of models) {
    const startedAt = Date.now();

    for (let attempt = 0; attempt < MAX_RATE_LIMIT_ATTEMPTS; attempt += 1) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: [
            {
              role: "user",
              parts: [
                {
                  text: "You are an expert accountant and document intelligence AI. Extract all key details from this invoice or receipt accurately. Keep discount (as a positive number) and shipping/delivery fees in their dedicated fields rather than duplicating them as line items when shown in the totals summary. Suggest a concise expense category (Software, Supplies, Travel, Meals, Utilities, Marketing, Professional Services, Equipment, or Other). Return strictly the structured JSON data according to the schema provided.",
                },
                {
                  inlineData: {
                    data: cleanBase64,
                    mimeType: mimeType || "image/jpeg",
                  },
                },
              ],
            },
          ],
          config: {
            httpOptions: { timeout: MODEL_TIMEOUT_MS },
            responseMimeType: "application/json",
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                vendorName: {
                  type: Type.STRING,
                  description: "Company or seller name",
                },
                invoiceNumber: {
                  type: Type.STRING,
                  description: "Invoice or receipt reference number",
                },
                invoiceDate: {
                  type: Type.STRING,
                  description: "Date of invoice in YYYY-MM-DD format",
                },
                dueDate: {
                  type: Type.STRING,
                  description: "Payment due date in YYYY-MM-DD format if printed",
                },
                currency: {
                  type: Type.STRING,
                  description: "Currency symbol or code (e.g. USD, EUR, VND, $)",
                },
                category: {
                  type: Type.STRING,
                  description: "Expense category: Software, Supplies, Travel, Meals, Utilities, Marketing, Professional Services, Equipment, or Other",
                },
                items: {
                  type: Type.ARRAY,
                  description: "List of purchased items or services (exclude summary discount/shipping/tax rows)",
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      description: { type: Type.STRING },
                      quantity: { type: Type.NUMBER },
                      unitPrice: { type: Type.NUMBER },
                      total: { type: Type.NUMBER },
                    },
                    required: ["description", "total"],
                  },
                },
                subtotal: { type: Type.NUMBER },
                discount: {
                  type: Type.NUMBER,
                  description: "Discount amount subtracted from subtotal as a positive number (0 if none)",
                },
                shipping: {
                  type: Type.NUMBER,
                  description: "Shipping or delivery fee if listed separately (0 if none)",
                },
                tax: { type: Type.NUMBER },
                totalAmount: {
                  type: Type.NUMBER,
                  description: "Final total payment amount",
                },
                paymentMethod: {
                  type: Type.STRING,
                  description: "Credit Card, Cash, Bank Transfer, etc.",
                },
              },
              required: ["vendorName", "invoiceDate", "totalAmount"],
            },
          },
        });

        const rawText = typeof response?.text === "string" ? response.text : "";
        if (!rawText.trim()) {
          throw new Error("Gemini returned an empty response body");
        }

        const parsedData = JSON.parse(rawText);
        parsedData.vendorName = cleanExtractedText(parsedData.vendorName);
        parsedData.invoiceNumber = cleanExtractedText(parsedData.invoiceNumber);
        parsedData.invoiceDate = cleanExtractedText(parsedData.invoiceDate);
        parsedData.dueDate = cleanExtractedText(parsedData.dueDate);
        parsedData.category = cleanExtractedText(parsedData.category) || "Other";
        parsedData.currency = cleanExtractedText(parsedData.currency) || "USD";
        parsedData.paymentMethod = cleanExtractedText(parsedData.paymentMethod);
        parsedData.discount = Math.abs(Number(parsedData.discount) || 0);
        parsedData.shipping = Number(parsedData.shipping) || 0;
        lastWorkingModelCache = { model, updatedAt: Date.now() };
        console.info(`[Gemini] model=${model} elapsedMs=${Date.now() - startedAt} status=succeeded`);
        return parsedData;
      } catch (error) {
        const elapsedMs = Date.now() - startedAt;
        const message = error?.message || String(error);
        lastError = message;

        if (!isTransientError(message)) {
          console.warn(`[Gemini] model=${model} elapsedMs=${elapsedMs} status=failed`);
          throw error;
        }

        if (isRateLimitError(message) && attempt + 1 < MAX_RATE_LIMIT_ATTEMPTS) {
          const backoffMs = 250 * 2 ** attempt;
          console.warn(`[Gemini] model=${model} status=rate_limited retryMs=${backoffMs}`);
          await sleep(backoffMs);
          continue;
        }

        console.warn(`[Gemini] model=${model} elapsedMs=${elapsedMs} status=failover`);
        break;
      } finally {
        const elapsedTime = Date.now() - startedAt;
        console.log(`Model: ${model}, Elapsed Time: ${elapsedTime}ms`);
      }
    }
  }

  throw new Error(
    lastError ||
      "No compatible Gemini model was available for invoice extraction."
  );
}

const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/gif",
  "application/pdf",
]);

const INVOICE_STORAGE_BUCKET = "invoice-files";

const MIME_TO_EXT = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "application/pdf": "pdf",
};

const MAX_BASE64_LENGTH = 6_000_000;

export async function POST(request) {
  let claimedSlot = false;
  let claimSupabase = null;
  let claimPeriodMonth = null;

  const releaseClaimedSlot = async () => {
    if (!claimedSlot || !claimSupabase || !claimPeriodMonth) return;
    claimedSlot = false;
    try {
      await claimSupabase.rpc("release_monthly_usage_slot", {
        target_period: claimPeriodMonth,
      });
    } catch (releaseErr) {
      console.error("Release monthly usage slot failed:", releaseErr);
    }
  };

  try {
    const { configured, user, supabase } = await getAuthenticatedUser();
    if (!configured) {
      return NextResponse.json(
        { error: "Authentication is not configured on this server." },
        { status: 503 }
      );
    }
    if (!user) {
      return NextResponse.json(
        { error: "Please sign in to continue." },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { imageBase64, mimeType } = body || {};

    if (typeof imageBase64 !== "string" || !imageBase64.trim()) {
      return NextResponse.json(
        { error: "Document data is required" },
        { status: 400 }
      );
    }

    const resolvedMimeType = mimeType || "image/jpeg";
    if (!ALLOWED_MIME_TYPES.has(resolvedMimeType)) {
      return NextResponse.json(
        {
          error:
            "Unsupported file type. Please upload JPG, PNG, WEBP, GIF, or PDF.",
        },
        { status: 400 }
      );
    }

    const cleanBase64 = imageBase64.includes(",")
      ? imageBase64.split(",")[1]
      : imageBase64;

    if (!cleanBase64 || cleanBase64.length > MAX_BASE64_LENGTH) {
      return NextResponse.json(
        {
          error:
            "Document is too large. Please upload a file under 4 MB.",
        },
        { status: 413 }
      );
    }

    const fileHash = computeFileHash(cleanBase64);
    if (!body?.allowDuplicate && fileHash) {
      const { data: existingFile, error: duplicateFileError } = await supabase
        .from("invoices")
        .select("id, source_file_name, data, status, created_at")
        .eq("user_id", user.id)
        .eq("file_hash", fileHash)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (duplicateFileError) throw duplicateFileError;
      if (existingFile) {
        return NextResponse.json(
          {
            error: "Duplicate file detected.",
            duplicate: true,
            duplicateReason: "matching_file",
            existingInvoice: existingFile,
          },
          { status: 409 }
        );
      }
    }

    // Check monthly plan quota AFTER duplicate file check (duplicates never consume quota)
    const periodMonth = getCurrentPeriodMonth();
    const [subscriptionRes, usageRes] = await Promise.all([
      supabase
        .from("subscriptions")
        .select("plan, status")
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase
        .from("usage_monthly")
        .select("extracted_count")
        .eq("user_id", user.id)
        .eq("period_month", periodMonth)
        .maybeSingle(),
    ]);

    if (subscriptionRes.error) throw subscriptionRes.error;
    if (usageRes.error) throw usageRes.error;

    const subscription = subscriptionRes.data;
    const planConfig = getPlanConfig(
      subscription?.status === "active" || !subscription ? subscription?.plan : "free"
    );
    const usedThisMonth = Number(usageRes.data?.extracted_count || 0);
    const quota = canExtractInvoice({
      used: usedThisMonth,
      limit: planConfig.monthlyLimit,
    });

    if (!quota.allowed) {
      return NextResponse.json(
        {
          error: `Monthly limit reached (${usedThisMonth}/${planConfig.monthlyLimit} on ${planConfig.name}). Upgrade your plan to extract more invoices this month.`,
          code: "quota_exceeded",
          plan: planConfig.id,
          used: usedThisMonth,
          limit: planConfig.monthlyLimit,
          remaining: 0,
        },
        { status: 402 }
      );
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "Server configuration error: Gemini API key is not set." },
        { status: 500 }
      );
    }

    // Atomically reserve 1 monthly quota slot BEFORE calling Gemini
    // Prevents multi-device / concurrent batch race conditions from exceeding the plan limit.
    let updatedUsed = usedThisMonth + 1;
    let useLegacyIncrement = false;
    const { data: claimedCount, error: claimError } = await supabase.rpc(
      "claim_monthly_usage_slot",
      { target_period: periodMonth }
    );

    if (claimError) {
      // Fallback gracefully if migration 202612250001 has not been applied yet
      if (claimError.code === "PGRST202" || /claim_monthly_usage_slot/i.test(claimError.message || "")) {
        useLegacyIncrement = true;
        console.warn("claim_monthly_usage_slot RPC missing; falling back to legacy increment.");
      } else {
        throw claimError;
      }
    } else if (claimedCount === null || claimedCount === undefined) {
      return NextResponse.json(
        {
          error: `Monthly limit reached (${planConfig.monthlyLimit}/${planConfig.monthlyLimit} on ${planConfig.name}). Upgrade your plan to extract more invoices this month.`,
          code: "quota_exceeded",
          plan: planConfig.id,
          used: planConfig.monthlyLimit,
          limit: planConfig.monthlyLimit,
          remaining: 0,
        },
        { status: 402 }
      );
    } else {
      claimedSlot = true;
      claimSupabase = supabase;
      claimPeriodMonth = periodMonth;
      updatedUsed = Number(claimedCount);
    }

    const ai = new GoogleGenAI({ apiKey });

    const parsedData = await generateInvoiceData(
      ai,
      cleanBase64,
      resolvedMimeType
    );
    const sourceFileName =
      typeof body?.fileName === "string"
        ? body.fileName.replace(/[\r\n]/g, " ").slice(0, 200)
        : "Document";

    const duplicateKey = buildDuplicateKey(parsedData);
    let isDuplicate = false;
    let duplicateOfId = null;

    if (duplicateKey) {
      const { data: existingBusinessInvoice, error: duplicateKeyError } = await supabase
        .from("invoices")
        .select("id")
        .eq("user_id", user.id)
        .eq("duplicate_key", duplicateKey)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (duplicateKeyError) throw duplicateKeyError;
      if (existingBusinessInvoice) {
        isDuplicate = true;
        duplicateOfId = existingBusinessInvoice.id;
      }
    }

    // Upload original invoice file privately to Supabase Storage for side-by-side history verification
    let sourceFilePath = null;
    let signedFileUrl = null;
    try {
      const ext = MIME_TO_EXT[resolvedMimeType] || "jpg";
      const candidatePath = `${user.id}/${randomUUID()}.${ext}`;
      const fileBuffer = Buffer.from(cleanBase64, "base64");
      const { error: uploadError } = await supabase.storage
        .from(INVOICE_STORAGE_BUCKET)
        .upload(candidatePath, fileBuffer, {
          contentType: resolvedMimeType,
          upsert: false,
        });
      if (uploadError) {
        console.warn("Store original invoice file skipped:", uploadError.message);
      } else {
        sourceFilePath = candidatePath;
        const { data: signedData } = await supabase.storage
          .from(INVOICE_STORAGE_BUCKET)
          .createSignedUrl(candidatePath, 3600);
        signedFileUrl = signedData?.signedUrl || null;
      }
    } catch (storageError) {
      console.warn("Store original invoice file error:", storageError?.message || storageError);
    }

    const insertPayload = {
      user_id: user.id,
      source_file_name: sourceFileName || "Document",
      data: parsedData,
      status: "extracted",
      file_hash: fileHash,
      duplicate_key: duplicateKey,
      is_duplicate: isDuplicate,
      duplicate_of_id: duplicateOfId,
    };
    if (sourceFilePath) {
      insertPayload.source_file_path = sourceFilePath;
      insertPayload.source_mime_type = resolvedMimeType;
    }

    const { data: invoice, error: saveError } = await supabase
      .from("invoices")
      .insert(insertPayload)
      .select("id")
      .single();

    if (saveError) {
      await releaseClaimedSlot();
      console.error("Save extracted invoice failed:", saveError);
      return NextResponse.json(
        { error: "Invoice was extracted but could not be saved to your account. Apply the Supabase database migration and try again." },
        { status: 500 }
      );
    }

    // Slot was already claimed atomically before Gemini.
    // Only use legacy increment if the atomic RPC migration hasn't been applied yet.
    if (useLegacyIncrement) {
      const { data: rpcCount, error: usageError } = await supabase.rpc(
        "increment_monthly_usage",
        { target_period: periodMonth }
      );
      if (usageError) {
        console.error("Increment monthly usage failed:", usageError);
      } else if (typeof rpcCount === "number") {
        updatedUsed = rpcCount;
      }
    } else {
      // Extraction & save succeeded — keep the claimed slot permanently
      claimedSlot = false;
    }

    return NextResponse.json({
      success: true,
      data: parsedData,
      invoiceId: invoice.id,
      signedFileUrl,
      sourceMimeType: sourceFilePath ? resolvedMimeType : null,
      isDuplicate,
      duplicateOfId,
      duplicateReason: isDuplicate ? "matching_invoice_fields" : null,
      usage: {
        plan: planConfig.id,
        used: updatedUsed,
        limit: planConfig.monthlyLimit,
        remaining: Math.max(0, planConfig.monthlyLimit - updatedUsed),
      },
    });
  } catch (error) {
    await releaseClaimedSlot();
    console.error("Gemini Extraction Error:", error);
    return NextResponse.json(
      {
        error:
          "Failed to extract invoice data. Please verify the file and try again.",
      },
      { status: 500 }
    );
  }
}
