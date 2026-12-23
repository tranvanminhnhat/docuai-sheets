import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/server";

const INVOICE_STORAGE_BUCKET = "invoice-files";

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
      .select("id, source_file_name, source_file_path, source_mime_type, data, status, is_duplicate, duplicate_of_id, created_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(500);

    if (error) throw error;

    const invoices = data || [];
    const paths = invoices.map((inv) => inv.source_file_path).filter(Boolean);
    const signedUrlMap = new Map();

    if (paths.length > 0) {
      const { data: signedList, error: signedError } = await supabase.storage
        .from(INVOICE_STORAGE_BUCKET)
        .createSignedUrls(paths, 3600);

      if (!signedError && Array.isArray(signedList)) {
        for (const item of signedList) {
          if (item?.path && item?.signedUrl) {
            signedUrlMap.set(item.path, item.signedUrl);
          }
        }
      }
    }

    const enriched = invoices.map((inv) => ({
      ...inv,
      signedFileUrl: inv.source_file_path ? signedUrlMap.get(inv.source_file_path) || null : null,
    }));

    return NextResponse.json({ invoices: enriched });
  } catch (error) {
    console.error("Load account invoices failed:", error);
    return NextResponse.json(
      { error: "Could not load this account's invoice history. Apply the Supabase database migration and try again." },
      { status: 500 }
    );
  }
}