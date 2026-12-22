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
      .from("invoices")
      .select("id, source_file_name, data, status, is_duplicate, duplicate_of_id, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(500);

    if (error) throw error;
    return NextResponse.json({ invoices: data || [] });
  } catch (error) {
    console.error("Load account invoices failed:", error);
    return NextResponse.json(
      { error: "Could not load this account's invoice history. Apply the Supabase database migration and try again." },
      { status: 500 }
    );
  }
}