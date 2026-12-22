import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/supabase/server";
import {
  appendInvoiceRow,
  appendInvoiceRows,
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
    const { data, invoiceId, invoiceIds, approvedDuplicateIds, approveDuplicate } = body || {};

    const batchMode = Array.isArray(invoiceIds);
    if (!batchMode) {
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
    } else {
      if (invoiceIds.length === 0 || invoiceIds.length > 5000) {
        return NextResponse.json(
          { error: "A batch must contain between 1 and 5000 invoice IDs." },
          { status: 400 }
        );
      }
      if (!invoiceIds.every((id) => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id))) {
        return NextResponse.json(
          { error: "Every batch invoice ID must be a valid UUID." },
          { status: 400 }
        );
      }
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

    // Load previously exported fingerprints for this user to prevent duplicate Sheets exports
    const { data: exportedHistory, error: historyError } = await supabase
      .from("invoices")
      .select("id, file_hash, duplicate_key")
      .eq("user_id", user.id)
      .eq("status", "exported");

    if (historyError) throw historyError;
    const exportedHashes = new Set(
      (exportedHistory || []).map((row) => row.file_hash).filter(Boolean)
    );
    const exportedKeys = new Set(
      (exportedHistory || []).map((row) => row.duplicate_key).filter(Boolean)
    );

    if (batchMode) {
      const uniqueIds = [...new Set(invoiceIds)];
      const approvedSet = new Set(
        Array.isArray(approvedDuplicateIds) ? approvedDuplicateIds : []
      );
      const { data: invoices, error: invoicesError } = await supabase
        .from("invoices")
        .select("id, data, status, is_duplicate, file_hash, duplicate_key")
        .eq("user_id", user.id)
        .in("id", uniqueIds);

      if (invoicesError) throw invoicesError;
      if (!invoices || invoices.length === 0) {
        return NextResponse.json(
          { error: "No account-owned invoices were found for this batch." },
          { status: 404 }
        );
      }

      const seenBatchHashes = new Set();
      const seenBatchKeys = new Set();
      const exportableInvoices = [];
      let skippedAlreadyExported = 0;
      let skippedDuplicates = 0;

      for (const invoice of invoices) {
        const isApproved = approvedSet.has(invoice.id);
        const matchesExportedHash = Boolean(invoice.file_hash && exportedHashes.has(invoice.file_hash));
        const matchesExportedKey = Boolean(invoice.duplicate_key && exportedKeys.has(invoice.duplicate_key));
        const isAlreadyExported = invoice.status === "exported" || matchesExportedHash || matchesExportedKey;
        const isBatchDup =
          Boolean(invoice.file_hash && seenBatchHashes.has(invoice.file_hash)) ||
          Boolean(invoice.duplicate_key && seenBatchKeys.has(invoice.duplicate_key));

        if (isAlreadyExported && !isApproved) {
          skippedAlreadyExported += 1;
          continue;
        }
        if ((invoice.is_duplicate || isBatchDup) && !isApproved) {
          skippedDuplicates += 1;
          continue;
        }

        if (invoice.file_hash) seenBatchHashes.add(invoice.file_hash);
        if (invoice.duplicate_key) seenBatchKeys.add(invoice.duplicate_key);
        exportableInvoices.push(invoice);
      }

      if (exportableInvoices.length === 0) {
        return NextResponse.json(
          {
            error:
              skippedAlreadyExported > 0
                ? "All selected invoices have already been exported to Google Sheets."
                : "No invoice rows were exported. Possible duplicates require explicit approval.",
            duplicateBlocked: true,
            alreadyExported: skippedAlreadyExported > 0,
            skippedAlreadyExported,
            skippedDuplicates,
          },
          { status: 409 }
        );
      }

      const refreshToken = decryptGoogleRefreshToken(settings.google_refresh_token_encrypted);
      const accessToken = await refreshGoogleAccessToken(refreshToken);

      await appendInvoiceRows({
        accessToken,
        spreadsheetId: settings.google_spreadsheet_id,
        invoices: exportableInvoices,
      });

      const exportedIds = exportableInvoices.map((invoice) => invoice.id);
      const { error: exportError } = await supabase
        .from("invoices")
        .update({ status: "exported", updated_at: new Date().toISOString() })
        .eq("user_id", user.id)
        .in("id", exportedIds);

      if (exportError) {
        console.error("Update batch export status failed:", exportError);
        return NextResponse.json(
          { error: "The batch was sent to Google Sheets, but its account history status could not be updated." },
          { status: 500 }
        );
      }

      const skipParts = [];
      if (skippedAlreadyExported > 0) skipParts.push(`${skippedAlreadyExported} already exported`);
      if (skippedDuplicates > 0) skipParts.push(`${skippedDuplicates} duplicate`);
      const suffix = skipParts.length > 0 ? ` (skipped ${skipParts.join(", ")})` : "";

      return NextResponse.json({
        success: true,
        exported: exportedIds.length,
        skippedAlreadyExported,
        skippedDuplicates,
        missing: uniqueIds.length - invoices.length,
        message: `${exportedIds.length} rows appended to Google Sheet successfully${suffix}`,
      });
    }

    // Single invoice export
    const { data: existingInvoice, error: readInvoiceError } = await supabase
      .from("invoices")
      .select("id, status, is_duplicate, file_hash, duplicate_key")
      .eq("id", invoiceId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (readInvoiceError) throw readInvoiceError;
    if (!existingInvoice) {
      return NextResponse.json(
        { error: "Invoice not found in your account." },
        { status: 404 }
      );
    }

    const otherExportedMatch = (exportedHistory || []).some(
      (row) =>
        row.id !== existingInvoice.id &&
        ((existingInvoice.file_hash && row.file_hash === existingInvoice.file_hash) ||
          (existingInvoice.duplicate_key && row.duplicate_key === existingInvoice.duplicate_key))
    );

    if ((existingInvoice.status === "exported" || otherExportedMatch) && !approveDuplicate) {
      return NextResponse.json(
        {
          error:
            existingInvoice.status === "exported"
              ? "This invoice has already been exported to Google Sheets."
              : "A matching invoice (same file or invoice details) has already been exported to Google Sheets.",
          duplicateBlocked: true,
          alreadyExported: true,
        },
        { status: 409 }
      );
    }

    if (existingInvoice.is_duplicate && !approveDuplicate) {
      return NextResponse.json(
        {
          error: "This invoice is marked as a possible duplicate. Confirm before exporting to Google Sheets.",
          duplicateBlocked: true,
          alreadyExported: false,
        },
        { status: 409 }
      );
    }

    const { error: updateDataError } = await supabase
      .from("invoices")
      .update({ data, updated_at: new Date().toISOString() })
      .eq("id", invoiceId)
      .eq("user_id", user.id);

    if (updateDataError) throw updateDataError;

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
          error.message?.startsWith("Google authorization expired") ||
          error.message?.startsWith("Could not refresh Google authorization") ||
          error.message?.startsWith("Google Sheets could not complete")
            ? error.message
            : "Failed to export to Google Sheets. Reconnect Google Sheets and try again.",
      },
      { status: 500 }
    );
  }
}
