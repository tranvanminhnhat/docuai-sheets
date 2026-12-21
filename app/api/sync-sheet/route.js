import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import {
  appendInvoiceRow,
  decryptGoogleRefreshToken,
  refreshGoogleAccessToken,
} from "@/lib/google-sheets";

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
    const { data, invoiceId } = body || {};

    if (!data || typeof data !== "object" || Array.isArray(data)) {
      return NextResponse.json(
        { error: "Valid invoice data payload is required." },
        { status: 400 }
      );
    }

    if (typeof invoiceId !== "string" || !/^[0-9a-f-]{36}$/i.test(invoiceId)) {
      return NextResponse.json(
        { error: "A valid account-owned invoice ID is required." },
        { status: 400 }
      );
    }

    const { data: settings, error: settingsError } = await supabase
      .from("user_settings")
      .select("google_refresh_token_encrypted, google_spreadsheet_id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (settingsError) throw settingsError;
    if (!settings?.google_spreadsheet_id || !settings?.google_refresh_token_encrypted) {
      return NextResponse.json(
        {
          error: "Connect Google Sheets in Integration Setup before exporting.",
        },
        { status: 400 }
      );
    }

    const { data: invoice, error: invoiceError } = await supabase
      .from("invoices")
      .update({ data, updated_at: new Date().toISOString() })
      .eq("id", invoiceId)
      .eq("user_id", user.id)
      .select("id")
      .maybeSingle();

    if (invoiceError) throw invoiceError;
    if (!invoice) {
      return NextResponse.json(
        { error: "Invoice not found in your account." },
        { status: 404 }
      );
    }

    const refreshToken = decryptGoogleRefreshToken(settings.google_refresh_token_encrypted);
    const accessToken = await refreshGoogleAccessToken(refreshToken);
    await appendInvoiceRow({
      accessToken,
      spreadsheetId: settings.google_spreadsheet_id,
      data,
    });

    const { error: exportError } = await supabase
      .from("invoices")
      .update({ status: "exported", updated_at: new Date().toISOString() })
      .eq("id", invoiceId)
      .eq("user_id", user.id);

    if (exportError) {
      console.error("Update invoice export status failed:", exportError);
      return NextResponse.json(
        { error: "The row was sent to Google Sheets, but the account history status could not be updated." },
        { status: 500 }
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
          error.message?.startsWith("Google authorization expired") || error.message?.startsWith("Could not refresh Google authorization") || error.message?.startsWith("Google Sheets could not complete")
            ? error.message
            : "Failed to export to Google Sheets. Reconnect Google Sheets and try again.",
      },
      { status: 500 }
    );
  }
}
