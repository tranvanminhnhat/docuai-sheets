import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { buildGoogleAuthorizationUrl } from "@/lib/google-sheets";
import { getAuthenticatedUser } from "@/lib/supabase/server";

const STATE_COOKIE = "docuai_google_oauth_state";

export async function GET(request) {
  const { configured, user } = await getAuthenticatedUser();
  if (!configured || !user) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  try {
    const state = randomBytes(32).toString("hex");
    const response = NextResponse.redirect(
      buildGoogleAuthorizationUrl({ requestUrl: request.url, state })
    );
    response.cookies.set(STATE_COOKIE, `${user.id}.${state}`, {
      httpOnly: true,
      secure: new URL(request.url).protocol === "https:",
      sameSite: "lax",
      path: "/api/google/callback",
      maxAge: 600,
    });
    return response;
  } catch (error) {
    console.error("Start Google Sheets connection failed:", error);
    return NextResponse.redirect(new URL("/?google=setup_error", request.url));
  }
}