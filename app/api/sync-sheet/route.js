import { NextResponse } from "next/server";

const WEBHOOK_TIMEOUT_MS = 15000;

/**
 * Validates that a user-supplied webhook URL targets an HTTPS Google Apps Script Web App.
 */
export function isAllowedAppsScriptUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "script.google.com" &&
      parsed.pathname.startsWith("/macros/s/")
    );
  } catch {
    return false;
  }
}

export async function POST(request) {
  try {
    const body = await request.json();
    const { data, customWebhookUrl } = body || {};

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return NextResponse.json(
        { error: "Valid invoice data payload is required." },
        { status: 400 }
      );
    }

    const trimmedCustomUrl =
      typeof customWebhookUrl === "string" ? customWebhookUrl.trim() : "";

    if (trimmedCustomUrl && !isAllowedAppsScriptUrl(trimmedCustomUrl)) {
      return NextResponse.json(
        {
          error:
            "Invalid Webhook URL. Please provide an HTTPS Google Apps Script Web App URL (https://script.google.com/macros/s/...).",
        },
        { status: 400 }
      );
    }

    const webhookUrl = trimmedCustomUrl || process.env.GOOGLE_SHEET_WEBHOOK_URL;

    if (!webhookUrl) {
      return NextResponse.json(
        {
          error:
            "Google Sheet Webhook URL is not configured. Please provide a webhook URL in Integration Setup or server environment.",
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
      signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
    });

    const responseText = await response.text();
    let parsed = null;
    try {
      parsed = responseText ? JSON.parse(responseText) : null;
    } catch {
      parsed = null;
    }

    if (!response.ok) {
      console.error(
        "Google Sheets Webhook HTTP Error:",
        response.status,
        responseText.slice(0, 300)
      );
      return NextResponse.json(
        {
          error:
            "Google Sheet webhook returned an error response. Verify your Web App deployment URL and permissions.",
        },
        { status: 502 }
      );
    }

    if (!parsed) {
      console.error(
        "Google Sheets Webhook Non-JSON Response:",
        responseText.slice(0, 300)
      );
      return NextResponse.json(
        {
          error:
            "Google Sheet webhook did not return valid JSON. Ensure Apps Script is deployed as a Web App with access set to Anyone.",
        },
        { status: 502 }
      );
    }

    if (parsed.status !== "success") {
      console.error("Google Sheets Apps Script Error:", parsed.message || parsed);
      return NextResponse.json(
        {
          error:
            "Google Sheet webhook failed to append the row. Please verify your Apps Script deployment.",
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "Row appended to Google Sheet successfully",
    });
  } catch (error) {
    console.error("Google Sheets Sync Error:", error);
    return NextResponse.json(
      {
        error:
          "Failed to sync to Google Sheet. Please verify your webhook configuration and try again.",
      },
      { status: 500 }
    );
  }
}
