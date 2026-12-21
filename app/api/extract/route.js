import { GoogleGenAI, Type } from "@google/genai";
import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/server";

const GEMINI_MODELS = [
  "gemini-3.8-flash",
  "gemini-3.7-flash",
  "gemini-3.5-flash",
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
  "gemini-flash-latest",
];

async function generateInvoiceData(ai, cleanBase64, mimeType) {
  let lastError = null;

  for (const model of GEMINI_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          {
            role: "user",
            parts: [
              {
                text: "You are an expert accountant and document intelligence AI. Extract all key details from this invoice or receipt image accurately. Return strictly the structured JSON data according to the schema provided.",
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
              currency: {
                type: Type.STRING,
                description: "Currency symbol or code (e.g. USD, EUR, VND, $)",
              },
              items: {
                type: Type.ARRAY,
                description: "List of purchased items or services",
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

      return JSON.parse(rawText);
    } catch (error) {
      const message = error?.message || String(error);
      lastError = message;

      const isUnavailableModel =
        message.includes("NOT_FOUND") ||
        message.includes("404") ||
        message.includes("503") ||
        message.includes("UNAVAILABLE") ||
        message.includes("high demand") ||
        message.includes("overloaded") ||
        message.includes("not available") ||
        message.includes("not found");

      if (!isUnavailableModel) {
        throw error;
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

const MAX_BASE64_LENGTH = 6_000_000;

export async function POST(request) {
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

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "Server configuration error: Gemini API key is not set." },
        { status: 500 }
      );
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
    const { data: invoice, error: saveError } = await supabase
      .from("invoices")
      .insert({
        user_id: user.id,
        source_file_name: sourceFileName || "Document",
        data: parsedData,
        status: "extracted",
      })
      .select("id")
      .single();

    if (saveError) {
      console.error("Save extracted invoice failed:", saveError);
      return NextResponse.json(
        { error: "Invoice was extracted but could not be saved to your account. Apply the Supabase database migration and try again." },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, data: parsedData, invoiceId: invoice.id });
  } catch (error) {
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
