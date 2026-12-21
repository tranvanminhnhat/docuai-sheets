import { NextResponse } from "next/server";
import {
  createInvoiceSpreadsheet,
  decryptGoogleRefreshToken,
  encryptGoogleRefreshToken,
  exchangeGoogleCode,
  refreshGoogleAccessToken,
} from "@/lib/google-sheets";
import { getAuthenticatedUser } from "@/lib/supabase/server";

const STATE_COOKIE = "docuai_google_oauth_state";

function redirectToHome(request, result) {
  const url = new URL("/", request.url);
  url.searchParams.set("google", result);
  const response = NextResponse.redirect(url);
  response.cookies.set(STATE_COOKIE, "", { path: "/api/google/callback", maxAge: 0 });
  return response;
}

export async function GET(request) {
  const url = new URL(request.url);
  const stateCookie = request.cookies.get(STATE_COOKIE)?.value || "";
  const [stateUserId, expectedState] = stateCookie.split(".");
  const returnedState = url.searchParams.get("state");

  if (!expectedState || !returnedState || returnedState !== expectedState) {
    return redirectToHome(request, "state_error");
  }

  const { configured, user, supabase } = await getAuthenticatedUser();
  if (!configured || !user || user.id !== stateUserId) {
    return redirectToHome(request, "account_error");
  }

  if (url.searchParams.has("error")) {
    return redirectToHome(request, "cancelled");
  }

  const code = url.searchParams.get("code");
  if (!code) return redirectToHome(request, "callback_error");

  try {
    const { data: existingSettings, error: settingsReadError } = await supabase
      .from("user_settings")
      .select("google_refresh_token_encrypted, google_spreadsheet_id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (settingsReadError) throw settingsReadError;

    const tokens = await exchangeGoogleCode({ code, requestUrl: request.url });
    const encryptedRefreshToken = tokens.refresh_token
      ? encryptGoogleRefreshToken(tokens.refresh_token)
      : existingSettings?.google_refresh_token_encrypted;

    if (!encryptedRefreshToken) {
      throw new Error("Google did not return offline access. Retry and approve the requested permissions.");
    }

    let spreadsheetId = existingSettings?.google_spreadsheet_id || null;
    let spreadsheetUrl = spreadsheetId
      ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit`
      : "";

    if (!spreadsheetId) {
      const refreshToken = decryptGoogleRefreshToken(encryptedRefreshToken);
      const accessToken = tokens.access_token || await refreshGoogleAccessToken(refreshToken);
      const spreadsheet = await createInvoiceSpreadsheet(accessToken);
      spreadsheetId = spreadsheet.id;
      spreadsheetUrl = spreadsheet.url;
    }

    const { error: saveError } = await supabase.from("user_settings").upsert(
      {
        user_id: user.id,
        google_refresh_token_encrypted: encryptedRefreshToken,
        google_spreadsheet_id: spreadsheetId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );

    if (saveError) throw saveError;
    return redirectToHome(request, "connected");
  } catch (error) {
    console.error("Complete Google Sheets connection failed:", error);
    return redirectToHome(request, "connection_error");
  }
}