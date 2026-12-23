import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/server";

export async function GET(request) {
  if (!request.headers.get("cookie")) {
    return NextResponse.json({ error: "Please sign in to continue." }, { status: 401 });
  }

  try {
    const { configured, user, supabase } = await getAuthenticatedUser();
    if (!configured) {
      return NextResponse.json({ error: "Authentication is not configured." }, { status: 503 });
    }
    if (!user) {
      return NextResponse.json({ error: "Please sign in to continue." }, { status: 401 });
    }

    const { data, error } = await supabase
      .from("user_settings")
      .select("google_refresh_token_encrypted, google_spreadsheet_id")
      .eq("user_id", user.id)
      .maybeSingle();

    if (error) throw error;
    return NextResponse.json({
      settings: {
        email: user.email || "",
        connected: Boolean(data?.google_spreadsheet_id && data?.google_refresh_token_encrypted),
        spreadsheetId: data?.google_spreadsheet_id || null,
        sheetViewUrl: data?.google_spreadsheet_id
          ? `https://docs.google.com/spreadsheets/d/${encodeURIComponent(data.google_spreadsheet_id)}/edit`
          : "",
      },
    });
  } catch (error) {
    console.error("Load account settings failed:", error);
    return NextResponse.json(
          { error: "Could not load this account's integration settings. Apply both Supabase migrations and try again." },
      { status: 500 }
    );
  }
}