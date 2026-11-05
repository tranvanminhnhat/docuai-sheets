import { NextResponse } from "next/server";

export async function POST(request) {
  try {
    const { data, customWebhookUrl } = await request.json();

    const webhookUrl =
      customWebhookUrl || process.env.GOOGLE_SHEET_WEBHOOK_URL;

    if (!webhookUrl) {
      return NextResponse.json(
        {
          error:
            "Google Sheet Webhook URL is not configured. Please provide a webhook URL in settings or in server environment.",
        },
        { status: 400 }
      );
    }

    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(data),
      redirect: "follow",
    });

    return NextResponse.json({
      success: true,
      message: "Row appended to Google Sheet successfully",
    });
  } catch (error) {
    console.error("Google Sheets Sync Error:", error);
    return NextResponse.json(
      { error: error.message || "Failed to sync to Google Sheet" },
      { status: 500 }
    );
  }
}
