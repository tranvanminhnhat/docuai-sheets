import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import { buildDuplicateKey } from "@/lib/invoice-duplicates";
import { recalculateInvoiceTotals } from "@/lib/invoice";

const INVOICE_STORAGE_BUCKET = "invoice-files";

function cleanFieldText(value) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  const normalized = trimmed.toLowerCase();
  if (
    normalized === "null" ||
    normalized === "undefined" ||
    normalized === "none" ||
    normalized === "n/a"
  ) {
    return "";
  }
  return trimmed;
}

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

export async function DELETE(request) {
  try {
    const { configured, user, supabase } = await getAuthenticatedUser();
    if (!configured) {
      return NextResponse.json({ error: "Authentication is not configured." }, { status: 503 });
    }
    if (!user) {
      return NextResponse.json({ error: "Please sign in to continue." }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const rawIds = Array.isArray(body?.ids)
      ? body.ids
      : typeof body?.id === "string"
        ? [body.id]
        : [];
    const uniqueIds = [...new Set(rawIds.filter((id) => typeof id === "string" && id.trim()))].slice(0, 500);

    if (uniqueIds.length === 0) {
      return NextResponse.json({ error: "Please select at least one invoice to delete." }, { status: 400 });
    }

    const { data: rowsToDelete, error: fetchError } = await supabase
      .from("invoices")
      .select("id, source_file_path")
      .eq("user_id", user.id)
      .in("id", uniqueIds);

    if (fetchError) throw fetchError;
    if (!rowsToDelete || rowsToDelete.length === 0) {
      return NextResponse.json({ error: "No matching invoices found." }, { status: 404 });
    }

    const targetIds = rowsToDelete.map((row) => row.id);
    const { error: deleteError } = await supabase
      .from("invoices")
      .delete()
      .eq("user_id", user.id)
      .in("id", targetIds);

    if (deleteError) throw deleteError;

    // Best-effort cleanup of stored original invoice files from private bucket
    const storagePaths = rowsToDelete.map((row) => row.source_file_path).filter(Boolean);
    if (storagePaths.length > 0) {
      const { error: storageError } = await supabase.storage
        .from(INVOICE_STORAGE_BUCKET)
        .remove(storagePaths);
      if (storageError) {
        console.warn("Delete invoice storage files warning:", storageError.message);
      }
    }

    return NextResponse.json({
      success: true,
      deletedIds: targetIds,
      deletedCount: targetIds.length,
    });
  } catch (error) {
    console.error("Delete account invoices failed:", error);
    return NextResponse.json(
      { error: "Could not delete selected invoices. Please try again." },
      { status: 500 }
    );
  }
}

export async function PATCH(request) {
  try {
    const { configured, user, supabase } = await getAuthenticatedUser();
    if (!configured) {
      return NextResponse.json({ error: "Authentication is not configured." }, { status: 503 });
    }
    if (!user) {
      return NextResponse.json({ error: "Please sign in to continue." }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const id = typeof body?.id === "string" ? body.id.trim() : "";
    const rawData = body?.data;

    if (!id) {
      return NextResponse.json({ error: "Invoice ID is required." }, { status: 400 });
    }
    if (!rawData || typeof rawData !== "object" || Array.isArray(rawData)) {
      return NextResponse.json({ error: "Valid invoice data is required." }, { status: 400 });
    }

    const recalculated = recalculateInvoiceTotals(rawData);
    const sanitizedData = {
      ...recalculated,
      vendorName: cleanFieldText(rawData.vendorName),
      invoiceNumber: cleanFieldText(rawData.invoiceNumber),
      invoiceDate: cleanFieldText(rawData.invoiceDate),
      dueDate: cleanFieldText(rawData.dueDate),
      category: cleanFieldText(rawData.category) || "Other",
      currency: cleanFieldText(rawData.currency) || "USD",
      paymentMethod: cleanFieldText(rawData.paymentMethod),
    };

    const duplicateKey = buildDuplicateKey(sanitizedData);

    const { data: updated, error: updateError } = await supabase
      .from("invoices")
      .update({
        data: sanitizedData,
        duplicate_key: duplicateKey,
      })
      .eq("id", id)
      .eq("user_id", user.id)
      .select("id, source_file_name, source_file_path, source_mime_type, data, status, is_duplicate, duplicate_of_id, created_at")
      .maybeSingle();

    if (updateError) throw updateError;
    if (!updated) {
      return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    }

    return NextResponse.json({
      success: true,
      invoice: updated,
    });
  } catch (error) {
    console.error("Update account invoice failed:", error);
    return NextResponse.json(
      { error: "Could not save invoice changes. Please try again." },
      { status: 500 }
    );
  }
}