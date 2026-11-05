import { GoogleGenAI, Type } from "@google/genai";
import { NextResponse } from "next/server";

export async function POST(request) {
  try {
    const { imageBase64, mimeType } = await request.json();

    if (!imageBase64) {
      return NextResponse.json(
        { error: "Image data is required" },
        { status: 400 }
      );
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "GEMINI_API_KEY is not configured in server environment" },
        { status: 500 }
      );
    }

    const ai = new GoogleGenAI({ apiKey });

    // Clean base64 data if it contains the data URL prefix
    const cleanBase64 = imageBase64.includes(",")
      ? imageBase64.split(",")[1]
      : imageBase64;

    const response = await ai.models.generateContent({
      model: "gemini-2.5-flash",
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

    const parsedData = JSON.parse(response.text);
    return NextResponse.json({ success: true, data: parsedData });
  } catch (error) {
    console.error("Gemini Extraction Error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to extract invoice data" },
      { status: 500 }
    );
  }
}
