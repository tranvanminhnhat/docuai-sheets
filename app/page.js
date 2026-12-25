"use client";

import { useState, useRef, useEffect } from "react";
import {
  FileSpreadsheet,
  Zap,
  UploadCloud,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Settings,
  RefreshCw,
  FileText,
  Trash2,
  Plus,
  LogOut,
  History,
  Search,
  ArrowRight,
  User,
  X,
  Check,
  Download,
} from "lucide-react";
import { createClient as createSupabaseClient } from "@/lib/supabase/client";
import {
  addInvoiceItem,
  deleteInvoiceItem,
  recalculateInvoiceTotals,
  toFiniteNumber,
  updateInvoiceItem,
} from "@/lib/invoice";
import {
  buildInvoicesCsv,
  evaluateInvoiceReview,
} from "@/lib/invoice-review";

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

function cleanMetadataValue(value) {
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

function isValidHttpUrl(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const parsed = new URL(value.trim());
    return (
      parsed.protocol === "https:" &&
      parsed.hostname === "docs.google.com" &&
      parsed.pathname.startsWith("/spreadsheets/")
    );
  } catch {
    return false;
  }
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function compressInvoiceImage(file) {
  if (!file.type?.startsWith("image/") || file.type === "image/gif") {
    return readFileAsDataUrl(file);
  }

  const dataUrl = await readFileAsDataUrl(file);
  const image = await new Promise((resolve, reject) => {
    const nextImage = new Image();
    nextImage.onload = () => resolve(nextImage);
    nextImage.onerror = () => reject(new Error(`Could not resize ${file.name}`));
    nextImage.src = dataUrl;
  });

  const maxDimension = 1600;
  const scale = Math.min(1, maxDimension / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext("2d");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  return canvas.toDataURL("image/jpeg", 0.82);
}

export default function Home() {
  // State
  const [file, setFile] = useState(null);
  const [filePreview, setFilePreview] = useState(null);
  const [base64Data, setBase64Data] = useState(null);
  const [mimeType, setMimeType] = useState(null);

  const [isExtracting, setIsExtracting] = useState(false);
  const [extractStep, setExtractStep] = useState("");
  const [extractedData, setExtractedData] = useState(null);
  const [invoiceId, setInvoiceId] = useState(null);
  const [invoiceStatus, setInvoiceStatus] = useState(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [isSavingInvoice, setIsSavingInvoice] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");
  const [saveError, setSaveError] = useState("");
  const [isDuplicate, setIsDuplicate] = useState(false);
  const [duplicateOfId, setDuplicateOfId] = useState(null);
  const [approveDuplicate, setApproveDuplicate] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [extractError, setExtractError] = useState(null);
  const [batchFiles, setBatchFiles] = useState([]);
  const [isBatchSelectMode, setIsBatchSelectMode] = useState(false);
  const [selectedBatchIndices, setSelectedBatchIndices] = useState([]);
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ completed: 0, failed: 0, total: 0 });
  const [batchResults, setBatchResults] = useState([]);

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncSuccess, setSyncSuccess] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [syncError, setSyncError] = useState(null);

  // Settings modal & Google Sheets connection
  const [showSettings, setShowSettings] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const accountMenuRef = useRef(null);
  const [accountEmail, setAccountEmail] = useState("");
  const [sheetViewUrl, setSheetViewUrl] = useState("");
  const [isGoogleConnected, setIsGoogleConnected] = useState(false);
  const [connectionNotice, setConnectionNotice] = useState("");
  const [accountError, setAccountError] = useState("");
  const [invoiceHistory, setInvoiceHistory] = useState([]);
  const [isHistorySelectMode, setIsHistorySelectMode] = useState(false);
  const [selectedHistoryIds, setSelectedHistoryIds] = useState([]);
  const [isDeletingHistory, setIsDeletingHistory] = useState(false);
  const [showReviewOnly, setShowReviewOnly] = useState(false);
  const [historySearch, setHistorySearch] = useState("");
  const [billing, setBilling] = useState(null);
  const [showUpgradeModal, setShowUpgradeModal] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState("");
  const [upgradeSubmitting, setUpgradeSubmitting] = useState(false);
  const [upgradeNotice, setUpgradeNotice] = useState("");
  const [upgradeError, setUpgradeError] = useState("");

  const fileInputRef = useRef(null);
  const hasValidSheetViewUrl = isValidHttpUrl(sheetViewUrl);

  useEffect(() => {
    if (!confirmDialog && !showUpgradeModal) return;
    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        setConfirmDialog(null);
        setShowUpgradeModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [confirmDialog, showUpgradeModal]);

  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const googleResult = query.get("google");
    if (googleResult) {
      const notices = {
        connected: "Google Sheets is connected. Your invoice spreadsheet is ready.",
        cancelled: "Google Sheets connection was cancelled.",
        setup_error: "Google Sheets OAuth is not configured on the server yet.",
        state_error: "Google connection could not be verified. Please try again.",
        account_error: "Sign in to the same DocuAI account that started Google connection.",
        callback_error: "Google did not complete the connection. Please try again.",
        connection_error: "Could not create or connect your Google Sheet. Check configuration and try again.",
      };
      setConnectionNotice(notices[googleResult] || "");
      setShowSettings(true);
      window.history.replaceState({}, "", window.location.pathname);
    }

    const loadAccountData = async () => {
      try {
        const [settingsResponse, invoicesResponse, billingResponse] = await Promise.all([
          fetch("/api/settings"),
          fetch("/api/invoices"),
          fetch("/api/billing"),
        ]);
        const settingsJson = await settingsResponse.json();
        const invoicesJson = await invoicesResponse.json();

        if (!settingsResponse.ok) throw new Error(settingsJson.error || "Could not load account settings.");
        if (!invoicesResponse.ok) throw new Error(invoicesJson.error || "Could not load invoice history.");

        setAccountEmail(settingsJson.settings.email || "");
        setSheetViewUrl(settingsJson.settings.sheetViewUrl || "");
        setIsGoogleConnected(Boolean(settingsJson.settings.connected));
        setInvoiceHistory(invoicesJson.invoices || []);

        if (billingResponse.ok) {
          const billingJson = await billingResponse.json();
          setBilling(billingJson.billing || null);
        }
      } catch (error) {
        setAccountError(error.message || "Could not load account data.");
      }
    };

    loadAccountData();
  }, []);

  useEffect(() => {
    if (!showAccountMenu) return undefined;
    const handlePointerDown = (event) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target)) {
        setShowAccountMenu(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === "Escape") setShowAccountMenu(false);
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showAccountMenu]);

  const refreshBilling = async () => {
    try {
      const response = await fetch("/api/billing");
      if (!response.ok) return;
      const json = await response.json();
      setBilling(json.billing || null);
    } catch {
      // Non-blocking refresh
    }
  };

  const openUpgradeModal = (reason = "") => {
    setUpgradeReason(reason);
    setUpgradeNotice("");
    setUpgradeError("");
    setShowUpgradeModal(true);
  };

  const handleRequestUpgrade = async (planId) => {
    setUpgradeSubmitting(true);
    setUpgradeError("");
    setUpgradeNotice("");
    try {
      const response = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan: planId }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.error || "Could not submit upgrade request.");
      }
      setUpgradeNotice(json.message || "Upgrade request saved.");
      await refreshBilling();
    } catch (error) {
      setUpgradeError(error.message || "Could not submit upgrade request.");
    } finally {
      setUpgradeSubmitting(false);
    }
  };

  const refreshInvoiceHistory = async () => {
    try {
      const response = await fetch("/api/invoices");
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || "Could not refresh invoice history.");
      setInvoiceHistory(json.invoices || []);
    } catch (error) {
      setAccountError(error.message || "Could not refresh invoice history.");
    }
  };

  const performSignOut = async () => {
    await createSupabaseClient().auth.signOut();
    window.location.assign("/login");
  };

  const handleSignOut = () => {
    setConfirmDialog({
      title: "Sign out of DocuAI?",
      message: accountEmail
        ? `Signed in as ${accountEmail}. Any unsaved edits on the current screen will be cleared.`
        : "Any unsaved edits on the current screen will be cleared.",
      confirmLabel: "Sign out",
      tone: "danger",
      onConfirm: performSignOut,
    });
  };

  // Convert SVG or uploaded file to base64
  const processUploadedFile = (uploadedFile) => {
    setExtractError(null);
    setSyncError(null);
    setSyncSuccess(false);
    setSyncMessage("");

    if (uploadedFile.size > MAX_UPLOAD_BYTES) {
      setFile(null);
      setFilePreview(null);
      setBase64Data(null);
      setExtractedData(null);
      setExtractError(
        "File is larger than 4 MB. Please upload a smaller PDF or image."
      );
      return;
    }

    setFile(uploadedFile);
    setExtractedData(null);
    setInvoiceId(null);

    compressInvoiceImage(uploadedFile)
      .then((result) => {
        const resolvedMimeType =
          String(result).match(/^data:([^;,]+)/i)?.[1]?.trim().toLowerCase() ||
          uploadedFile.type ||
          "image/jpeg";
        setFilePreview(result);
        setBase64Data(result);
        setMimeType(resolvedMimeType);
      })
      .catch((error) => {
        setExtractError(error.message);
      });
  };

  // Call Extraction API
  const handleExtract = async () => {
    if (!base64Data) return;

    setIsExtracting(true);
    setExtractError(null);
    setSyncError(null);
    setSyncSuccess(false);
    setSyncMessage("");

    setExtractStep("Inspecting invoice layout with Gemini Flash...");
    await new Promise((r) => setTimeout(r, 400));

    try {
      setExtractStep("Parsing structured line items & metadata...");

      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          imageBase64: base64Data,
          mimeType: mimeType || "image/png",
          fileName: file?.name || "Document",
        }),
      });

      const json = await res.json();
      if (res.status === 409 && json.duplicate) {
        const existing = json.existingInvoice;
        setExtractedData(existing?.data || null);
        setInvoiceId(existing?.id || null);
        setInvoiceStatus(existing?.status || null);
        setIsDuplicate(true);
        setDuplicateOfId(existing?.id || null);
        setApproveDuplicate(false);
        setExtractError(
          existing?.status === "exported"
            ? "Duplicate skipped — this exact file was already extracted and exported to Google Sheets."
            : "Duplicate skipped — this exact file already exists in your invoice history."
        );
        await refreshInvoiceHistory();
        return;
      }
      if (res.status === 402 && json.code === "quota_exceeded") {
        setExtractError(json.error || "Monthly extraction limit reached.");
        openUpgradeModal(json.error || "Monthly extraction limit reached.");
        await refreshBilling();
        return;
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to parse document");
      }

      setExtractStep("Applying JSON schema validation...");
      await new Promise((r) => setTimeout(r, 300));

      setExtractedData(json.data);
      setInvoiceId(json.invoiceId);
      setInvoiceStatus("extracted");
      setHasUnsavedChanges(false);
      setSaveNotice("");
      setSaveError("");
      setIsDuplicate(Boolean(json.isDuplicate));
      setDuplicateOfId(json.duplicateOfId || null);
      setApproveDuplicate(false);
      await Promise.all([refreshInvoiceHistory(), refreshBilling()]);
    } catch (err) {
      setExtractError(err.message);
    } finally {
      setIsExtracting(false);
      setExtractStep("");
    }
  };

  // Call Google Sheets Sync API
  const handleSyncToSheet = async (forceApprove = false) => {
    if (!extractedData || !invoiceId) return;

    setIsSyncing(true);
    setSyncError(null);
    setSyncSuccess(false);
    setSyncMessage("");

    try {
      if (hasUnsavedChanges) {
        const saveRes = await fetch("/api/invoices", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: invoiceId, data: extractedData }),
        });
        if (saveRes.ok) {
          const saveJson = await saveRes.json();
          setHasUnsavedChanges(false);
          if (saveJson?.invoice?.data) {
            setInvoiceHistory((prev) =>
              prev.map((inv) =>
                inv.id === invoiceId ? { ...inv, data: saveJson.invoice.data } : inv
              )
            );
          }
        }
      }

      const res = await fetch("/api/sync-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data: extractedData,
          invoiceId,
          approveDuplicate: forceApprove || approveDuplicate,
        }),
      });

      const json = await res.json();
      if (res.status === 409 && json.duplicateBlocked) {
        setIsSyncing(false);
        setConfirmDialog({
          title: json.alreadyExported
            ? "Invoice already exported"
            : "Possible duplicate invoice",
          message: `${json.error} Exporting again will append a duplicate row to Google Sheets.`,
          confirmLabel: "Export anyway",
          tone: "warning",
          onConfirm: () => handleSyncToSheet(true),
        });
        return;
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to append to Google Sheet");
      }

      setInvoiceStatus("exported");
      setSyncSuccess(true);
      setSyncMessage(json.message || "Row appended to Google Sheet successfully");
      await refreshInvoiceHistory();
    } catch (err) {
      setSyncError(err.message);
    } finally {
      setIsSyncing(false);
    }
  };

  // Batch processing helpers
  const processBatchFiles = (uploadedFiles) => {
    const files = Array.from(uploadedFiles || []).filter((uploadedFile) => {
      const mimeType = uploadedFile.type || "";
      return mimeType.startsWith("image/") || mimeType === "application/pdf";
    });

    if (files.length === 0) {
      setExtractError("Please choose JPG, PNG, WEBP, GIF, or PDF files.");
      return;
    }

    const planBatchLimit = billing?.batchLimit || 5;
    if (files.length > planBatchLimit) {
      const reason = `Your ${billing?.planName || "Free"} plan supports up to ${planBatchLimit} files per batch. Upgrade to process larger batches at once.`;
      setExtractError(reason);
      setBatchFiles(files.slice(0, planBatchLimit));
      setBatchProgress({ completed: 0, failed: 0, total: planBatchLimit });
      setBatchResults([]);
      openUpgradeModal(reason);
      return;
    }

    if (files.length > 5000) {
      setExtractError("A batch is limited to 5000 files. Please split the remaining files into another batch.");
      setBatchFiles(files.slice(0, 5000));
      setBatchProgress({ completed: 0, failed: 0, total: 5000 });
    } else {
      setBatchFiles(files);
      setBatchProgress({ completed: 0, failed: 0, total: files.length });
    }
    setBatchResults([]);
    setExtractError(null);
  };

  const handleBatchExtract = async (targetIndices = null) => {
    if (batchFiles.length === 0 || isBatchProcessing) return;

    const targetFiles =
      Array.isArray(targetIndices) && targetIndices.length > 0
        ? targetIndices.map((idx) => batchFiles[idx]).filter(Boolean)
        : batchFiles;
    if (targetFiles.length === 0) return;

    setIsBatchProcessing(true);
    setIsBatchSelectMode(false);
    setSelectedBatchIndices([]);
    setExtractError(null);
    setSyncError(null);
    setSyncSuccess(false);
    setSyncMessage("");

    const validFiles = targetFiles.filter((uploadedFile) => uploadedFile.size <= MAX_UPLOAD_BYTES);
    const oversizedFiles = targetFiles.filter((uploadedFile) => uploadedFile.size > MAX_UPLOAD_BYTES);
    const results = oversizedFiles.map((uploadedFile) => ({
      name: uploadedFile.name,
      status: "failed",
      invoiceId: null,
      data: null,
      error: "File is larger than 4 MB.",
    }));

    let completed = 0;
    let failed = oversizedFiles.length;
    let duplicateSkipped = 0;
    setBatchResults([...results]);
    setBatchProgress({ completed, failed, duplicateSkipped, total: batchFiles.length });

    let nextIndex = 0;
    const workerCount = Math.min(3, validFiles.length);

    const publishResult = (result) => {
      const existingIndex = results.findIndex((item) => item.name === result.name);
      if (existingIndex >= 0) results[existingIndex] = result;
      else results.push(result);

      if (result.status === "completed") completed += 1;
      else if (result.status === "duplicate") duplicateSkipped += 1;
      else failed += 1;

      setBatchResults([...results]);
      setBatchProgress({ completed, failed, duplicateSkipped, total: batchFiles.length });
    };

    const worker = async () => {
      while (nextIndex < validFiles.length) {
        const index = nextIndex++;
        const uploadedFile = validFiles[index];

        try {
          const dataUrl = await compressInvoiceImage(uploadedFile);
          const cleanBase64 = String(dataUrl).includes(",")
            ? String(dataUrl).split(",")[1]
            : String(dataUrl);
          const resolvedMimeType = String(dataUrl).match(/^data:([^;,]+)/)?.[1]
            || (uploadedFile.type === "image/gif" ? "image/gif" : "image/jpeg");

          const response = await fetch("/api/extract", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              imageBase64: cleanBase64,
              mimeType: resolvedMimeType,
              fileName: uploadedFile.name,
            }),
          });
          const json = await response.json();
          if (response.status === 409 && json.duplicate) {
            publishResult({
              name: uploadedFile.name,
              status: "duplicate",
              invoiceId: null,
              data: json.existingInvoice?.data || null,
              isDuplicate: true,
              existingInvoice: json.existingInvoice,
              error: null,
            });
            continue;
          }
          if (response.status === 402 && json.code === "quota_exceeded") {
            publishResult({
              name: uploadedFile.name,
              status: "failed",
              invoiceId: null,
              data: null,
              error: json.error || "Monthly extraction limit reached.",
            });
            openUpgradeModal(json.error || "Monthly extraction limit reached.");
            continue;
          }
          if (!response.ok || !json.success) {
            throw new Error(json.error || "Failed to extract invoice.");
          }

          publishResult({
            name: uploadedFile.name,
            status: "completed",
            invoiceId: json.invoiceId,
            data: json.data,
            error: null,
          });
        } catch (error) {
          publishResult({
            name: uploadedFile.name,
            status: "failed",
            invoiceId: null,
            data: null,
            error: error.message || "Failed to extract invoice.",
          });
        }
      }
    };

    await Promise.all(Array.from({ length: workerCount }, () => worker()));
    setIsBatchProcessing(false);
    await Promise.all([refreshInvoiceHistory(), refreshBilling()]);
  };

  const handleBatchSyncToSheet = async (approvedIds = []) => {
    const invoiceIds = batchResults
      .filter((result) => result.status === "completed" && result.invoiceId)
      .map((result) => result.invoiceId);

    if (invoiceIds.length === 0) {
      setSyncError("No successfully extracted invoices are available to export.");
      return;
    }

    setIsSyncing(true);
    setSyncError(null);
    setSyncSuccess(false);
    setSyncMessage("");

    try {
      const response = await fetch("/api/sync-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceIds,
          approvedDuplicateIds: approvedIds,
        }),
      });
      const json = await response.json();
      if (response.status === 409 && json.duplicateBlocked) {
        setIsSyncing(false);
        setConfirmDialog({
          title: json.alreadyExported
            ? "Batch already exported"
            : "Possible duplicates in batch",
          message: `${json.error} Exporting anyway will append duplicate rows to Google Sheets.`,
          confirmLabel: "Export anyway",
          tone: "warning",
          onConfirm: () => handleBatchSyncToSheet(invoiceIds),
        });
        return;
      }
      if (!response.ok || !json.success) {
        throw new Error(json.error || "Failed to export invoice batch.");
      }

      setSyncSuccess(true);
      setSyncMessage(json.message || `${invoiceIds.length} rows exported successfully`);
      await refreshInvoiceHistory();
    } catch (error) {
      setSyncError(error.message);
    } finally {
      setIsSyncing(false);
    }
  };

  // Line item and metadata manipulation helpers
  const clearSyncStatus = () => {
    setSyncSuccess(false);
    setSyncMessage("");
    setSyncError(null);
  };

  const handleUpdateMetadata = (field, value) => {
    setExtractedData((prev) => (prev ? { ...prev, [field]: value } : prev));
    setHasUnsavedChanges(true);
    setSaveNotice("");
    setSaveError("");
    clearSyncStatus();
  };

  const handleTaxChange = (value) => {
    setExtractedData((prev) =>
      prev ? recalculateInvoiceTotals({ ...prev, tax: value }) : prev
    );
    setHasUnsavedChanges(true);
    setSaveNotice("");
    setSaveError("");
    clearSyncStatus();
  };

  const handleDiscountChange = (value) => {
    setExtractedData((prev) =>
      prev ? recalculateInvoiceTotals({ ...prev, discount: value }) : prev
    );
    setHasUnsavedChanges(true);
    setSaveNotice("");
    setSaveError("");
    clearSyncStatus();
  };

  const handleShippingChange = (value) => {
    setExtractedData((prev) =>
      prev ? recalculateInvoiceTotals({ ...prev, shipping: value }) : prev
    );
    setHasUnsavedChanges(true);
    setSaveNotice("");
    setSaveError("");
    clearSyncStatus();
  };

  const handleUpdateItem = (index, field, value) => {
    setExtractedData((prev) =>
      prev ? updateInvoiceItem(prev, index, field, value) : prev
    );
    setHasUnsavedChanges(true);
    setSaveNotice("");
    setSaveError("");
    clearSyncStatus();
  };

  const handleDeleteItem = (index) => {
    const targetItem = extractedData?.items?.[index];
    const label = targetItem?.description || `Row ${index + 1}`;
    const total = toFiniteNumber(targetItem?.total, 0).toFixed(2);
    setConfirmDialog({
      title: "Delete line item?",
      message: `Remove "${label}" ($${total}) from this invoice and recalculate totals?`,
      confirmLabel: "Delete item",
      tone: "danger",
      onConfirm: () => {
        setExtractedData((prev) => (prev ? deleteInvoiceItem(prev, index) : prev));
        setHasUnsavedChanges(true);
        setSaveNotice("");
        setSaveError("");
        clearSyncStatus();
      },
    });
  };

  const handleAddItem = () => {
    setConfirmDialog({
      title: "Add line item?",
      message: "Append a new editable row to this invoice? Totals will update when you enter a price.",
      confirmLabel: "Add row",
      tone: "default",
      onConfirm: () => {
        setExtractedData((prev) => (prev ? addInvoiceItem(prev) : prev));
        setHasUnsavedChanges(true);
        setSaveNotice("");
        setSaveError("");
        clearSyncStatus();
      },
    });
  };

  const handleSaveInvoice = async () => {
    if (!invoiceId || !extractedData || isSavingInvoice) return;
    setIsSavingInvoice(true);
    setSaveNotice("");
    setSaveError("");
    try {
      const response = await fetch("/api/invoices", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: invoiceId, data: extractedData }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.error || "Could not save invoice changes.");
      }
      const updated = json.invoice;
      if (updated?.data) {
        setExtractedData(updated.data);
      }
      setInvoiceHistory((prev) =>
        prev.map((inv) =>
          inv.id === invoiceId
            ? {
                ...inv,
                data: updated?.data || extractedData,
              }
            : inv
        )
      );
      setHasUnsavedChanges(false);
      setSaveNotice("Changes saved");
    } catch (error) {
      setSaveError(error.message || "Could not save invoice changes.");
    } finally {
      setIsSavingInvoice(false);
    }
  };

  const handleLoadInvoice = (invoice) => {
    setInvoiceId(invoice.id);
    setInvoiceStatus(invoice.status || null);
    setHasUnsavedChanges(false);
    setSaveNotice("");
    setSaveError("");
    setIsDuplicate(Boolean(invoice.is_duplicate));
    setDuplicateOfId(invoice.duplicate_of_id || null);
    setApproveDuplicate(false);
    const raw = invoice.data || {};
    const itemsSum = Array.isArray(raw.items)
      ? raw.items.reduce((sum, item) => sum + toFiniteNumber(item?.total, 0), 0)
      : 0;
    const normalized =
      toFiniteNumber(raw.subtotal, 0) === 0 && itemsSum > 0
        ? recalculateInvoiceTotals(raw)
        : raw;
    setExtractedData(normalized);
    setFile({
      name: invoice.source_file_name,
      size: 0,
      type: invoice.source_mime_type || "",
      status: invoice.status,
      createdAt: invoice.created_at,
    });
    setFilePreview(invoice.signedFileUrl || null);
    setBase64Data(null);
    setMimeType(invoice.source_mime_type || null);
    setExtractError(null);
    clearSyncStatus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const normalizedHistorySearch = historySearch.trim().toLowerCase();
  const needsReviewCount = invoiceHistory.filter(
    (invoice) => evaluateInvoiceReview(invoice.data).needsReview
  ).length;
  const activeReview = extractedData ? evaluateInvoiceReview(extractedData) : { needsReview: false, reasons: [] };

  const baseFilteredHistory = normalizedHistorySearch
    ? invoiceHistory.filter((invoice) => {
        const searchable = [
          invoice.source_file_name,
          invoice.status,
          invoice.data?.vendorName,
          invoice.data?.invoiceNumber,
          invoice.data?.invoiceDate,
          invoice.data?.dueDate,
          invoice.data?.category,
          invoice.data?.currency,
          invoice.data?.totalAmount,
          invoice.data?.paymentMethod,
        ]
          .filter((value) => value !== null && value !== undefined)
          .join(" ")
          .toLowerCase();
        return searchable.includes(normalizedHistorySearch);
      })
    : invoiceHistory;

  const filteredInvoiceHistory = showReviewOnly
    ? baseFilteredHistory.filter((invoice) => evaluateInvoiceReview(invoice.data).needsReview)
    : baseFilteredHistory;

  const handleExportCsv = () => {
    const targetInvoices =
      isHistorySelectMode && selectedHistoryIds.length > 0
        ? filteredInvoiceHistory.filter((inv) => selectedHistoryIds.includes(inv.id))
        : filteredInvoiceHistory;
    if (targetInvoices.length === 0) return;

    const csv = buildInvoicesCsv(targetInvoices);
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const today = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `docuai-invoices-${today}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const savedFilteredInvoices = filteredInvoiceHistory.filter(
    (invoice) => invoice.status !== "exported"
  );

  const visibleHistoryIds = filteredInvoiceHistory.map((invoice) => invoice.id);
  const allVisibleHistorySelected =
    visibleHistoryIds.length > 0 &&
    visibleHistoryIds.every((id) => selectedHistoryIds.includes(id));

  const toggleHistorySelection = (id) => {
    setSelectedHistoryIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const toggleSelectAllHistory = () => {
    if (allVisibleHistorySelected) {
      setSelectedHistoryIds((prev) => prev.filter((id) => !visibleHistoryIds.includes(id)));
    } else {
      setSelectedHistoryIds((prev) => [...new Set([...prev, ...visibleHistoryIds])]);
    }
  };

  const performDeleteHistory = async (ids) => {
    setIsDeletingHistory(true);
    setAccountError("");
    try {
      const response = await fetch("/api/invoices", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
      });
      const json = await response.json();
      if (!response.ok || !json.success) {
        throw new Error(json.error || "Could not delete selected invoices.");
      }
      const deletedSet = new Set(json.deletedIds || ids);
      setInvoiceHistory((prev) => prev.filter((inv) => !deletedSet.has(inv.id)));
      setSelectedHistoryIds((prev) => prev.filter((id) => !deletedSet.has(id)));
      setIsHistorySelectMode(false);
      if (invoiceId && deletedSet.has(invoiceId)) {
        setInvoiceId(null);
        setInvoiceStatus(null);
        setExtractedData(null);
        setFile(null);
        setFilePreview(null);
        setBase64Data(null);
        setMimeType(null);
        setIsDuplicate(false);
        setDuplicateOfId(null);
        clearSyncStatus();
      }
    } catch (error) {
      setAccountError(error.message || "Could not delete selected invoices.");
    } finally {
      setIsDeletingHistory(false);
    }
  };

  const requestDeleteHistory = (ids) => {
    const uniqueIds = [...new Set(ids.filter(Boolean))];
    if (uniqueIds.length === 0) return;
    setConfirmDialog({
      title:
        uniqueIds.length === 1
          ? "Delete this invoice from history?"
          : `Delete ${uniqueIds.length} invoices from history?`,
      message:
        "This removes the selected record(s) and any stored original files from DocuAI only. Rows already exported to Google Sheets remain untouched. Monthly usage counts are not refunded.",
      confirmLabel: uniqueIds.length === 1 ? "Delete invoice" : `Delete ${uniqueIds.length} invoices`,
      tone: "danger",
      onConfirm: () => performDeleteHistory(uniqueIds),
    });
  };

  const handleExportSavedInvoices = async (approvedIds = [], explicitIds = null) => {
    const invoiceIds =
      Array.isArray(explicitIds) && explicitIds.length > 0
        ? explicitIds
        : savedFilteredInvoices.map((invoice) => invoice.id);
    if (invoiceIds.length === 0) return;

    setIsSyncing(true);
    setSyncError(null);
    setSyncSuccess(false);
    setSyncMessage("");

    try {
      const response = await fetch("/api/sync-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceIds,
          approvedDuplicateIds: approvedIds,
        }),
      });
      const json = await response.json();
      if (response.status === 409 && json.duplicateBlocked) {
        setIsSyncing(false);
        setConfirmDialog({
          title: json.alreadyExported
            ? "Invoices already exported"
            : "Possible duplicates detected",
          message: `${json.error} Exporting anyway will append duplicate rows to Google Sheets.`,
          confirmLabel: "Export anyway",
          tone: "warning",
          onConfirm: () => handleExportSavedInvoices(invoiceIds),
        });
        return;
      }
      if (!response.ok || !json.success) {
        throw new Error(json.error || "Failed to export saved invoices.");
      }

      if (invoiceId && invoiceIds.includes(invoiceId)) {
        setInvoiceStatus("exported");
      }
      setSyncSuccess(true);
      setSyncMessage(json.message || `${json.exported ?? invoiceIds.length} rows exported successfully`);
      await refreshInvoiceHistory();
    } catch (error) {
      setSyncError(error.message);
    } finally {
      setIsSyncing(false);
    }
  };

  const requestExportSavedInvoices = (explicitIds = null) => {
    if (!isGoogleConnected) {
      setShowSettings(true);
      return;
    }
    const targetIds =
      Array.isArray(explicitIds) && explicitIds.length > 0
        ? explicitIds
        : savedFilteredInvoices.map((invoice) => invoice.id);
    const count = targetIds.length;
    if (count === 0) return;
    setConfirmDialog({
      title: `Export ${count} saved invoice${count === 1 ? "" : "s"}?`,
      message:
        Array.isArray(explicitIds) && explicitIds.length > 0
          ? "Only your selected unexported invoices will be appended to Google Sheets in one batch. Duplicates are skipped automatically."
          : "All unexported invoices shown in history will be appended to Google Sheets in one batch. Duplicate or already-exported rows are skipped automatically.",
      confirmLabel: `Export ${count}`,
      tone: "default",
      onConfirm: async () => {
        await handleExportSavedInvoices([], targetIds);
        if (Array.isArray(explicitIds) && explicitIds.length > 0) {
          setIsHistorySelectMode(false);
          setSelectedHistoryIds([]);
        }
      },
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text-primary)] font-sans">
      {/* Top Header */}
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]">
              <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <h1 className="text-[15px] font-medium tracking-tight text-[var(--text-primary)]">
              DocuAI
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {billing && (
              <button
                type="button"
                onClick={() => openUpgradeModal()}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 font-mono text-xs tabular-nums text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <span className="font-sans font-medium text-[var(--text-primary)]">{billing.planName}</span>
                <span className={billing.remaining === 0 ? "text-[var(--danger-text)]" : "text-[var(--text-muted)]"}>
                  {billing.used}/{billing.limit}
                </span>
              </button>
            )}

            {hasValidSheetViewUrl && (
              <a
                href={sheetViewUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 text-xs font-medium text-[var(--accent-text)] transition-colors hover:bg-emerald-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <span>Open Sheet</span>
                <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
              </a>
            )}

            <button
              type="button"
              onClick={() => setShowSettings(true)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <Settings className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span className="hidden sm:inline">Integration Setup</span>
            </button>

            <div className="relative" ref={accountMenuRef}>
              <button
                type="button"
                onClick={() => setShowAccountMenu((open) => !open)}
                aria-label="Account menu"
                aria-expanded={showAccountMenu}
                aria-haspopup="menu"
                title={accountEmail || "Account"}
                className={`inline-flex h-9 w-9 items-center justify-center rounded-full border text-xs font-semibold uppercase transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  showAccountMenu
                    ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                    : "border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text-primary)] hover:border-[var(--accent-border)] hover:bg-[var(--surface-raised)]"
                }`}
              >
                {accountEmail ? accountEmail.charAt(0) : <User className="h-4 w-4 text-[var(--text-secondary)]" strokeWidth={1.75} />}
              </button>

              {showAccountMenu && (
                <div
                  role="menu"
                  aria-label="Account options"
                  className="absolute right-0 top-11 z-50 w-64 overflow-hidden rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-2xl shadow-black/60"
                >
                  <div className="border-b border-[var(--border)] px-3.5 py-3">
                    <p className="text-[11px] font-medium text-[var(--text-muted)]">Signed in as</p>
                    <p className="mt-0.5 truncate text-xs font-medium text-[var(--text-primary)]">
                      {accountEmail || "Active account"}
                    </p>
                  </div>

                  <div className="p-1.5">
                    {billing && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setShowAccountMenu(false);
                          openUpgradeModal();
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)]"
                      >
                        <span>{billing.planName} plan</span>
                        <span className="font-mono tabular-nums text-[var(--text-muted)]">
                          {billing.used}/{billing.limit}
                        </span>
                      </button>
                    )}

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowAccountMenu(false);
                        setShowSettings(true);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)]"
                    >
                      <Settings className="h-3.5 w-3.5 text-[var(--text-muted)]" strokeWidth={1.5} />
                      <span>Integration Setup</span>
                    </button>
                  </div>

                  <div className="border-t border-[var(--border)] p-1.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setShowAccountMenu(false);
                        handleSignOut();
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--danger-text)] transition-colors hover:bg-rose-500/10"
                    >
                      <LogOut className="h-3.5 w-3.5" strokeWidth={1.5} />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-4 px-4 py-5 sm:px-6">
        {accountError && (
          <div role="alert" className="rounded-lg border border-[var(--warn-border)] bg-[var(--warn-soft)] px-4 py-3 text-sm text-[var(--warn-text)]">
            {accountError} Check that the account data migration has been applied in Supabase.
          </div>
        )}

        {/* Full-Height 3-Pane Workspace */}
        <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-12">
          {/* Left Column: Document Upload, Preview & Saved Record Info (3 cols) */}
          <div className="flex flex-col lg:col-span-3">
            <div className="flex h-full min-h-[540px] flex-col rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="mb-4 flex items-center justify-between border-b border-[var(--border)] pb-3">
                <h2 className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                  <FileText className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.5} />
                  Source document
                </h2>
                {file && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDialog({
                        title: "Clear current document?",
                        message: "Remove the current document and extracted review data from the workspace?",
                        confirmLabel: "Clear",
                        tone: "danger",
                        onConfirm: () => {
                          setFile(null);
                          setFilePreview(null);
                          setBase64Data(null);
                          setMimeType(null);
                          setExtractedData(null);
                          setInvoiceId(null);
                          setInvoiceStatus(null);
                          setIsDuplicate(false);
                          setDuplicateOfId(null);
                          setApproveDuplicate(false);
                          setExtractError(null);
                          clearSyncStatus();
                        },
                      })
                    }
                    className="rounded px-1.5 py-0.5 text-xs text-[var(--text-muted)] transition-colors hover:text-[var(--danger-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                  >
                    Clear
                  </button>
                )}
              </div>

              {!filePreview && !file && batchFiles.length === 0 ? (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (e.dataTransfer.files?.length) {
                      if (e.dataTransfer.files.length === 1) {
                        processUploadedFile(e.dataTransfer.files[0]);
                      } else {
                        processBatchFiles(e.dataTransfer.files);
                      }
                    }
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="group flex flex-1 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-input)] p-6 text-center transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--surface-raised)]"
                >
                  <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]">
                    <UploadCloud className="h-5 w-5" strokeWidth={1.5} />
                  </div>
                  <p className="text-sm font-medium text-[var(--text-primary)]">
                    Drop invoices or browse files
                  </p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    JPG, PNG, WEBP, or PDF up to 4 MB
                  </p>
                  <button
                    type="button"
                    className="mt-4 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-white/[0.06]"
                  >
                    Browse files
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*,application/pdf"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length === 1) {
                        processUploadedFile(e.target.files[0]);
                      } else if (e.target.files?.length > 1) {
                        processBatchFiles(e.target.files);
                      }
                    }}
                  />
                </div>
              ) : filePreview ? (
                <div className="flex flex-1 flex-col gap-3">
                  <div className="relative flex flex-1 items-center justify-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-input)] p-2">
                    {mimeType === "application/pdf" ? (
                      <iframe
                        src={filePreview}
                        title="Uploaded PDF Invoice"
                        className="h-[380px] w-full rounded bg-white"
                      />
                    ) : (
                      <img
                        src={filePreview}
                        alt="Uploaded Invoice"
                        className="max-h-[380px] w-auto rounded object-contain"
                      />
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 px-1 text-xs">
                    <span className="min-w-0 truncate font-medium text-[var(--text-secondary)]">
                      {file?.name || "Document"}
                    </span>
                    {!base64Data && filePreview ? (
                      <a
                        href={filePreview}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 font-medium text-[var(--accent-text)] hover:underline underline-offset-4"
                      >
                        <span>Open full</span>
                        <ExternalLink className="h-3 w-3" strokeWidth={1.5} />
                      </a>
                    ) : (
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {file?.size
                          ? `${(file.size / 1024).toFixed(1)} KB`
                          : "Ready"}
                      </span>
                    )}
                  </div>

                  {base64Data ? (
                    <button
                      type="button"
                      onClick={handleExtract}
                      disabled={isExtracting}
                      className="flex min-h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[var(--text-primary)] px-4 text-sm font-medium text-[#0c0d0e] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isExtracting ? (
                        <>
                          <RefreshCw className="h-4 w-4 animate-spin" />
                          <span>Processing...</span>
                        </>
                      ) : (
                        <>
                          <Zap className="h-4 w-4" strokeWidth={1.75} />
                          <span>Extract Data with Gemini</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <dl className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface-input)] px-3 py-2.5 text-xs">
                      <div className="flex items-center gap-2">
                        <dt className="text-[var(--text-muted)]">Status</dt>
                        <dd className={`font-medium ${file?.status === "exported" ? "text-[var(--accent-text)]" : "text-[var(--warn-text)]"}`}>
                          {file?.status === "exported" ? "Exported" : "Saved"}
                        </dd>
                      </div>
                      {file?.createdAt && (
                        <div className="flex items-center gap-2">
                          <dt className="text-[var(--text-muted)]">Saved</dt>
                          <dd className="font-mono tabular-nums text-[var(--text-secondary)]">
                            {new Date(file.createdAt).toLocaleDateString()}
                          </dd>
                        </div>
                      )}
                    </dl>
                  )}
                </div>
              ) : batchFiles.length > 0 ? (
                <div className="flex flex-1 flex-col gap-3">
                  <div className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface-input)] px-3.5 py-2.5">
                    <div>
                      <p className="text-sm font-medium text-[var(--text-primary)]">{batchFiles.length} invoices queued</p>
                      <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {(() => {
                          const duplicateCount = batchResults.filter((r) => r.status === "duplicate").length;
                          const parts = [
                            `${batchProgress.completed} completed`,
                            duplicateCount > 0 ? `${duplicateCount} skipped` : null,
                            `${batchProgress.failed} failed`,
                          ].filter(Boolean);
                          return parts.join(" · ");
                        })()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDialog({
                          title: "Clear batch queue?",
                          message: `Remove all ${batchFiles.length} queued file(s) and their current batch results?`,
                          confirmLabel: "Clear batch",
                          tone: "danger",
                          onConfirm: () => {
                            setBatchFiles([]);
                            setIsBatchSelectMode(false);
                            setSelectedBatchIndices([]);
                            setBatchResults([]);
                            setBatchProgress({ completed: 0, failed: 0, total: 0 });
                          },
                        })
                      }
                      className="rounded px-1.5 py-0.5 text-xs text-[var(--text-muted)] transition-colors hover:text-[var(--danger-text)]"
                    >
                      Clear batch
                    </button>
                  </div>

                  {batchProgress.total > 0 && (
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface-raised)]">
                      <div
                        className="h-full bg-[var(--accent)] transition-opacity"
                        style={{
                          width: `${Math.min(
                            100,
                            ((batchProgress.completed +
                              batchProgress.failed +
                              batchResults.filter((r) => r.status === "duplicate").length) /
                              batchProgress.total) *
                              100
                          )}%`,
                        }}
                      />
                    </div>
                  )}

                  {(() => {
                    const removableIndices = batchFiles
                      .slice(0, 100)
                      .map((uploadedFile, idx) => {
                        const result = batchResults.find((item) => item.name === uploadedFile.name);
                        return !isBatchProcessing && result?.status !== "completed" ? idx : null;
                      })
                      .filter((idx) => idx !== null);
                    const validSelected = selectedBatchIndices.filter((idx) =>
                      removableIndices.includes(idx)
                    );
                    const allSelected =
                      removableIndices.length > 0 &&
                      removableIndices.every((idx) => validSelected.includes(idx));
                    const activeSelect = isBatchSelectMode && !isBatchProcessing && removableIndices.length > 0;

                    return (
                      <>
                        {!isBatchProcessing && removableIndices.length > 1 && (
                          <div className="flex items-center justify-between gap-2 px-1 text-xs">
                            {activeSelect ? (
                              <>
                                <div className="flex items-center gap-3">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setSelectedBatchIndices(allSelected ? [] : removableIndices)
                                    }
                                    className="font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                                  >
                                    {allSelected ? "Deselect all" : "Select all"}
                                  </button>
                                  {validSelected.length > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setConfirmDialog({
                                          title: `Remove ${validSelected.length} selected file(s)?`,
                                          message:
                                            "These files will be removed from the upload queue before extraction. No quota is used.",
                                          confirmLabel: `Remove ${validSelected.length}`,
                                          tone: "danger",
                                          onConfirm: () => {
                                            const removeSet = new Set(validSelected);
                                            const removedNames = new Set(
                                              batchFiles
                                                .filter((_, i) => removeSet.has(i))
                                                .map((f) => f.name)
                                            );
                                            setBatchFiles((prev) => prev.filter((_, i) => !removeSet.has(i)));
                                            setBatchResults((prev) =>
                                              prev.filter((item) => !removedNames.has(item.name))
                                            );
                                            setSelectedBatchIndices([]);
                                            setIsBatchSelectMode(false);
                                          },
                                        })
                                      }
                                      className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium text-[var(--danger-text)] transition-colors hover:bg-rose-500/15"
                                    >
                                      <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                                      <span>Delete ({validSelected.length})</span>
                                    </button>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsBatchSelectMode(false);
                                    setSelectedBatchIndices([]);
                                  }}
                                  className="text-xs font-medium text-[var(--accent-text)] transition-colors hover:text-emerald-300"
                                >
                                  Done
                                </button>
                              </>
                            ) : (
                              <div className="ml-auto">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedBatchIndices([]);
                                    setIsBatchSelectMode(true);
                                  }}
                                  className="text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                                >
                                  Select
                                </button>
                              </div>
                            )}
                          </div>
                        )}

                        <div className="max-h-[320px] flex-1 space-y-1.5 overflow-y-auto pr-1">
                          {batchFiles.slice(0, 100).map((uploadedFile, index) => {
                            const result = batchResults.find((item) => item.name === uploadedFile.name);
                            const canRemove = !isBatchProcessing && result?.status !== "completed";
                            const isChecked = validSelected.includes(index);
                            const toggleRow = () =>
                              setSelectedBatchIndices((prev) =>
                                prev.includes(index)
                                  ? prev.filter((i) => i !== index)
                                  : [...prev, index]
                              );
                            return (
                              <div
                                key={`${uploadedFile.name}-${index}`}
                                onClick={activeSelect && canRemove ? toggleRow : undefined}
                                className={`group flex items-center justify-between gap-2 rounded-lg border px-3 py-2 transition-colors ${
                                  activeSelect && canRemove ? "cursor-pointer" : ""
                                } ${
                                  activeSelect && isChecked
                                    ? "border-[var(--accent-border)] bg-[var(--accent-soft)]"
                                    : "border-[var(--border)] bg-[var(--surface-input)]"
                                }`}
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                  {activeSelect && canRemove && (
                                    <span
                                      role="checkbox"
                                      aria-checked={isChecked}
                                      aria-label={`Select ${uploadedFile.name}`}
                                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
                                        isChecked
                                          ? "border-emerald-400 bg-emerald-500 text-[#0c0d0e]"
                                          : "border-white/25 bg-white/[0.04] group-hover:border-white/45"
                                      }`}
                                    >
                                      {isChecked && <Check className="h-3 w-3" strokeWidth={3} />}
                                    </span>
                                  )}
                                  <span className="min-w-0 flex-1 truncate text-xs text-[var(--text-secondary)]" title={uploadedFile.name}>
                                    {uploadedFile.name}
                                  </span>
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5">
                                  <span className={`text-[11px] font-medium ${result?.status === "completed" ? "text-[var(--accent-text)]" : result?.status === "failed" ? "text-[var(--danger-text)]" : result?.status === "duplicate" ? "text-[var(--warn-text)]" : "text-[var(--text-muted)]"}`}>
                                    {result?.status === "completed" ? "Completed" : result?.status === "failed" ? "Failed" : result?.status === "duplicate" ? "Duplicate skipped" : "Queued"}
                                  </span>
                                  {!activeSelect && canRemove && (
                                    <button
                                      type="button"
                                      aria-label={`Remove ${uploadedFile.name}`}
                                      title="Remove file"
                                      onClick={() => {
                                        setBatchFiles((prev) => prev.filter((_, i) => i !== index));
                                        setBatchResults((prev) => prev.filter((item) => item.name !== uploadedFile.name));
                                      }}
                                      className="inline-flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 hover:bg-rose-500/15 hover:text-[var(--danger-text)]"
                                    >
                                      <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                          {batchFiles.length > 100 && (
                            <p className="text-center font-mono text-xs text-[var(--text-muted)]">+{batchFiles.length - 100} more files</p>
                          )}
                        </div>
                      </>
                    );
                  })()}

                  {batchResults.length > 0 && batchResults.some((result) => result.status === "failed") && (
                    <p className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
                      {batchResults.filter((result) => result.status === "failed").length} file(s) failed. Keep the files and retry extraction.
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const removableSelected = isBatchSelectMode
                        ? selectedBatchIndices.filter((idx) => {
                            const f = batchFiles[idx];
                            if (!f) return false;
                            const r = batchResults.find((item) => item.name === f.name);
                            return r?.status !== "completed";
                          })
                        : [];
                      handleBatchExtract(removableSelected.length > 0 ? removableSelected : null);
                    }}
                    disabled={isBatchProcessing}
                    className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-[var(--text-primary)] px-4 text-sm font-medium text-[#0c0d0e] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isBatchProcessing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" strokeWidth={1.75} />}
                    {isBatchProcessing
                      ? "Processing batch..."
                      : isBatchSelectMode && selectedBatchIndices.length > 0
                        ? `Extract selected (${selectedBatchIndices.length})`
                        : "Extract all invoices"}
                  </button>

                  {batchResults.some((result) => result.status === "completed") && (
                    <button
                      type="button"
                      onClick={() => handleBatchSyncToSheet()}
                      disabled={isSyncing}
                      className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-4 text-sm font-medium text-[var(--accent-text)] transition-colors hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isSyncing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" strokeWidth={1.5} />}
                      {isSyncing ? "Exporting batch..." : "Export completed rows to Sheets"}
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex flex-1 flex-col justify-between gap-4">
                  <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-input)] p-4">
                    <div className="flex items-start gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)]">
                        <FileText className="h-4 w-4" strokeWidth={1.5} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[var(--text-primary)]">
                          {file?.name || "Saved invoice"}
                        </p>
                        <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                          Original file not stored for older records
                        </p>
                      </div>
                    </div>
                    <dl className="mt-4 space-y-2 border-t border-[var(--border)] pt-3 text-xs">
                      <div className="flex items-center justify-between">
                        <dt className="text-[var(--text-muted)]">Status</dt>
                        <dd className={`font-medium ${file?.status === "exported" ? "text-[var(--accent-text)]" : "text-[var(--warn-text)]"}`}>
                          {file?.status === "exported" ? "Exported" : "Saved"}
                        </dd>
                      </div>
                      {file?.createdAt && (
                        <div className="flex items-center justify-between">
                          <dt className="text-[var(--text-muted)]">Saved</dt>
                          <dd className="font-mono tabular-nums text-[var(--text-secondary)]">
                            {new Date(file.createdAt).toLocaleDateString()}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>

                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (e.dataTransfer.files?.length) {
                        if (e.dataTransfer.files.length === 1) {
                          processUploadedFile(e.dataTransfer.files[0]);
                        } else {
                          processBatchFiles(e.dataTransfer.files);
                        }
                      }
                    }}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex flex-1 cursor-pointer flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface-input)] p-5 text-center transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--surface-raised)]"
                  >
                    <UploadCloud className="mb-2 h-5 w-5 text-[var(--text-muted)]" strokeWidth={1.5} />
                    <p className="text-xs font-medium text-[var(--text-secondary)]">
                      Upload new invoice
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      Drop or click to browse
                    </p>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*,application/pdf"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.length === 1) {
                          processUploadedFile(e.target.files[0]);
                        } else if (e.target.files?.length > 1) {
                          processBatchFiles(e.target.files);
                        }
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Status Indicator */}
              {isExtracting && (
                <div className="mt-3 flex items-center gap-2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface-raised)] p-3 text-xs text-[var(--text-secondary)]">
                  <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent)]" />
                  <span>{extractStep}</span>
                </div>
              )}

              {/* Error Message */}
              {extractError && (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                  <div>
                    <p className="font-medium">Extraction failed</p>
                    <p className="mt-0.5">{extractError}</p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Center Column: Extracted Structured Data & Sync (6 cols) */}
          <div className="flex flex-col lg:col-span-6">
            <div className="flex h-full min-h-[540px] flex-col justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <div>
                <div className="mb-4 flex items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-medium text-[var(--text-primary)]">
                      Extracted data
                    </h2>
                    {extractedData && invoiceStatus === "exported" && (
                      <span className="rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-text)]">
                        Exported
                      </span>
                    )}
                    {extractedData && invoiceStatus !== "exported" && (
                      <span className="rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-text)]">
                        Ready to Export
                      </span>
                    )}
                    {extractedData && isDuplicate && (
                      <span className="rounded-md border border-[var(--warn-border)] bg-[var(--warn-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warn-text)]">
                        Possible Duplicate
                      </span>
                    )}
                    {extractedData && activeReview.needsReview && (
                      <span
                        title={activeReview.reasons.join(" · ")}
                        className="rounded-md border border-[var(--warn-border)] bg-[var(--warn-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--warn-text)]"
                      >
                        Needs review
                      </span>
                    )}
                  </div>

                  {extractedData && (
                    <div className="flex items-center gap-2">
                      {invoiceId && hasUnsavedChanges && (
                        <button
                          type="button"
                          onClick={handleSaveInvoice}
                          disabled={isSavingInvoice}
                          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-medium text-[var(--accent-text)] transition-colors hover:bg-emerald-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-50"
                        >
                          {isSavingInvoice ? (
                            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Check className="h-3.5 w-3.5" strokeWidth={2} />
                          )}
                          <span>{isSavingInvoice ? "Saving..." : "Save changes"}</span>
                        </button>
                      )}
                      {!hasUnsavedChanges && saveNotice && (
                        <span role="status" className="text-xs font-medium text-[var(--accent-text)]">
                          {saveNotice}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={handleAddItem}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        <Plus className="h-3.5 w-3.5" strokeWidth={1.5} />
                        <span>Add row</span>
                      </button>
                    </div>
                  )}
                </div>

                {saveError && (
                  <p role="alert" className="mb-3 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2 text-xs text-[var(--danger-text)]">
                    {saveError}
                  </p>
                )}

                {extractedData && activeReview.needsReview && (
                  <div className="mb-3 flex items-start gap-2 rounded-lg border border-[var(--warn-border)] bg-[var(--warn-soft)] px-3 py-2 text-xs text-[var(--warn-text)]">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span>
                      <strong>Needs review:</strong> {activeReview.reasons.join(" · ")}
                    </span>
                  </div>
                )}

                {!extractedData ? (
                  <div className="flex flex-col items-center justify-center px-4 py-28 text-center">
                    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-input)] text-[var(--text-muted)]">
                      <FileSpreadsheet className="h-6 w-6" strokeWidth={1.5} />
                    </div>
                    <h3 className="text-sm font-medium text-[var(--text-primary)]">
                      No data extracted yet
                    </h3>
                    <p className="mt-1 max-w-xs text-xs text-[var(--text-muted)]">
                      Upload an invoice or select one from history to review and export.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-4">
                    {/* Key Metadata Grid */}
                    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-input)] p-3">
                        <label className="mb-1 block whitespace-nowrap text-[11px] font-medium text-[var(--text-muted)]">
                          Vendor Name
                        </label>
                        <input
                          type="text"
                          value={extractedData.vendorName || ""}
                          onChange={(e) =>
                            handleUpdateMetadata("vendorName", e.target.value)
                          }
                          className="w-full rounded bg-transparent text-sm font-medium text-[var(--text-primary)] outline-none focus:ring-1 focus:ring-[var(--accent)]"
                        />
                      </div>

                      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-input)] p-3">
                        <label className="mb-1 block whitespace-nowrap text-[11px] font-medium text-[var(--text-muted)]">
                          Invoice #
                        </label>
                        <input
                          type="text"
                          value={extractedData.invoiceNumber || ""}
                          onChange={(e) =>
                            handleUpdateMetadata("invoiceNumber", e.target.value)
                          }
                          className="w-full rounded bg-transparent font-mono text-sm font-medium tabular-nums text-[var(--text-primary)] outline-none focus:ring-1 focus:ring-[var(--accent)]"
                        />
                      </div>

                      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-input)] p-3">
                        <label className="mb-1 block whitespace-nowrap text-[11px] font-medium text-[var(--text-muted)]">
                          Invoice date
                        </label>
                        <input
                          type="text"
                          value={extractedData.invoiceDate || ""}
                          onChange={(e) =>
                            handleUpdateMetadata("invoiceDate", e.target.value)
                          }
                          className="w-full rounded bg-transparent font-mono text-sm font-medium tabular-nums text-[var(--text-primary)] outline-none focus:ring-1 focus:ring-[var(--accent)]"
                        />
                      </div>

                      <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-input)] p-3">
                        <label className="mb-1 block whitespace-nowrap text-[11px] font-medium text-[var(--text-muted)]">
                          Payment method
                        </label>
                        <input
                          type="text"
                          value={cleanMetadataValue(extractedData.paymentMethod)}
                          placeholder="Not specified"
                          onChange={(e) =>
                            handleUpdateMetadata("paymentMethod", e.target.value)
                          }
                          className="w-full rounded bg-transparent text-sm font-medium text-[var(--text-primary)] outline-none placeholder:font-normal placeholder:text-[var(--text-muted)] focus:ring-1 focus:ring-[var(--accent)]"
                        />
                      </div>
                    </div>

                    {/* Secondary Accounting Fields: Due date & Category */}
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <label className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-input)] px-3 py-2">
                        <span className="shrink-0 text-[11px] font-medium text-[var(--text-muted)]">Due date</span>
                        <input
                          type="text"
                          value={cleanMetadataValue(extractedData.dueDate)}
                          placeholder="YYYY-MM-DD"
                          onChange={(e) => handleUpdateMetadata("dueDate", e.target.value)}
                          className="w-28 bg-transparent text-right font-mono text-xs tabular-nums text-[var(--text-secondary)] outline-none placeholder:text-[var(--text-muted)] focus:text-[var(--text-primary)]"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-input)] px-3 py-2">
                        <span className="shrink-0 text-[11px] font-medium text-[var(--text-muted)]">Category</span>
                        <select
                          value={cleanMetadataValue(extractedData.category) || "Other"}
                          onChange={(e) => handleUpdateMetadata("category", e.target.value)}
                          className="bg-transparent text-right text-xs font-medium text-[var(--text-secondary)] outline-none focus:text-[var(--text-primary)]"
                        >
                          <option value="Software" className="bg-[#131517]">Software</option>
                          <option value="Supplies" className="bg-[#131517]">Supplies</option>
                          <option value="Travel" className="bg-[#131517]">Travel</option>
                          <option value="Meals" className="bg-[#131517]">Meals</option>
                          <option value="Utilities" className="bg-[#131517]">Utilities</option>
                          <option value="Marketing" className="bg-[#131517]">Marketing</option>
                          <option value="Professional Services" className="bg-[#131517]">Professional Services</option>
                          <option value="Equipment" className="bg-[#131517]">Equipment</option>
                          <option value="Other" className="bg-[#131517]">Other</option>
                        </select>
                      </label>
                    </div>

                    {/* Line Items Table */}
                    <div className="overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-input)]">
                      <div className="max-h-[260px] overflow-y-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="sticky top-0 border-b border-[var(--border)] bg-[var(--surface-raised)] text-[11px] font-medium text-[var(--text-secondary)]">
                            <tr>
                              <th className="px-3 py-2.5">Description</th>
                              <th className="w-16 px-2 py-2.5 text-center">Qty</th>
                              <th className="w-24 px-2 py-2.5 text-right">Price</th>
                              <th className="w-28 px-2 py-2.5 text-right">Total</th>
                              <th className="w-9 px-2 py-2.5"><span className="sr-only">Actions</span></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--border)]">
                            {extractedData.items?.map((item, idx) => (
                              <tr
                                key={idx}
                                className="transition-colors hover:bg-white/[0.02]"
                              >
                                <td className="px-3 py-2.5">
                                  <input
                                    type="text"
                                    value={item.description || ""}
                                    onChange={(e) =>
                                      handleUpdateItem(
                                        idx,
                                        "description",
                                        e.target.value
                                      )
                                    }
                                    className="w-full rounded-md border border-transparent bg-transparent px-1.5 py-1 text-[var(--text-primary)] outline-none transition-colors hover:border-white/10 hover:bg-white/[0.03] focus:border-emerald-500/40 focus:bg-white/[0.04]"
                                  />
                                </td>
                                <td className="px-2 py-2.5 text-center">
                                  <input
                                    type="number"
                                    value={item.quantity ?? 1}
                                    onChange={(e) =>
                                      handleUpdateItem(
                                        idx,
                                        "quantity",
                                        e.target.value
                                      )
                                    }
                                    className="w-14 rounded-md border border-transparent bg-transparent px-2 py-1 text-center font-mono tabular-nums text-[var(--text-secondary)] outline-none transition-colors hover:border-white/10 hover:bg-white/[0.03] focus:border-emerald-500/40 focus:bg-white/[0.04] focus:text-[var(--text-primary)]"
                                  />
                                </td>
                                <td className="px-2 py-2.5 text-right">
                                  <input
                                    type="number"
                                    step="0.01"
                                    value={item.unitPrice ?? 0}
                                    onChange={(e) =>
                                      handleUpdateItem(
                                        idx,
                                        "unitPrice",
                                        e.target.value
                                      )
                                    }
                                    className="w-20 rounded-md border border-transparent bg-transparent px-2 py-1 text-right font-mono tabular-nums text-[var(--text-secondary)] outline-none transition-colors hover:border-white/10 hover:bg-white/[0.03] focus:border-emerald-500/40 focus:bg-white/[0.04] focus:text-[var(--text-primary)]"
                                  />
                                </td>
                                <td className="px-2 py-2.5 text-right font-mono font-medium tabular-nums text-[var(--text-primary)]">
                                  ${toFiniteNumber(item.total, 0).toFixed(2)}
                                </td>
                                <td className="px-2 py-2.5 text-center">
                                  <button
                                    type="button"
                                    aria-label={`Delete item ${idx + 1}`}
                                    onClick={() => handleDeleteItem(idx)}
                                    className="rounded p-1 text-[var(--text-muted)] transition-colors hover:text-[var(--danger-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Financial Totals Row */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-input)] px-4 py-3 text-xs">
                      <div className="flex flex-wrap items-center gap-4 text-[var(--text-secondary)]">
                        <div>
                          Subtotal{" "}
                          <span className="ml-1 font-mono font-medium tabular-nums text-[var(--text-primary)]">
                            {toFiniteNumber(extractedData.subtotal, 0).toFixed(2)}
                          </span>
                        </div>
                        <label className="flex items-center gap-1">
                          <span>Discount</span>
                          <input
                            type="number"
                            step="0.01"
                            value={extractedData.discount ?? 0}
                            onChange={(e) => handleDiscountChange(e.target.value)}
                            className="w-16 rounded-md border border-white/10 bg-white/[0.02] px-2 py-1 text-right font-mono font-medium tabular-nums text-[var(--text-primary)] outline-none transition-colors hover:border-white/20 focus:border-emerald-500/40 focus:bg-white/[0.04]"
                          />
                        </label>
                        <label className="flex items-center gap-1">
                          <span>Shipping</span>
                          <input
                            type="number"
                            step="0.01"
                            value={extractedData.shipping ?? 0}
                            onChange={(e) => handleShippingChange(e.target.value)}
                            className="w-16 rounded-md border border-white/10 bg-white/[0.02] px-2 py-1 text-right font-mono font-medium tabular-nums text-[var(--text-primary)] outline-none transition-colors hover:border-white/20 focus:border-emerald-500/40 focus:bg-white/[0.04]"
                          />
                        </label>
                        <label className="flex items-center gap-1">
                          <span>Tax</span>
                          <input
                            type="number"
                            step="0.01"
                            value={extractedData.tax ?? 0}
                            onChange={(e) => handleTaxChange(e.target.value)}
                            className="w-16 rounded-md border border-white/10 bg-white/[0.02] px-2 py-1 text-right font-mono font-medium tabular-nums text-[var(--text-primary)] outline-none transition-colors hover:border-white/20 focus:border-emerald-500/40 focus:bg-white/[0.04]"
                          />
                        </label>
                      </div>

                      <div className="flex items-baseline gap-2.5">
                        <span className="text-xs font-medium text-[var(--text-secondary)]">
                          Total
                        </span>
                        <span className="font-mono text-lg font-medium tabular-nums text-[var(--accent-text)]">
                          {extractedData.currency || "$"}
                          {toFiniteNumber(extractedData.totalAmount, 0).toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Action Bottom Section */}
              {extractedData && (
                <div className="mt-5 flex flex-col gap-3 border-t border-[var(--border)] pt-4">
                  <button
                    type="button"
                    onClick={() => (isGoogleConnected ? handleSyncToSheet() : setShowSettings(true))}
                    disabled={isSyncing || !invoiceId}
                    className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-6 text-sm font-medium text-[#062118] transition-colors hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isSyncing ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin" />
                        <span>Syncing to Google Sheets...</span>
                      </>
                    ) : (
                      <>
                        <FileSpreadsheet className="h-4 w-4" strokeWidth={1.75} />
                        <span>{isGoogleConnected ? "Append Row to Google Sheet" : "Connect Google Sheets to Export"}</span>
                      </>
                    )}
                  </button>

                  {/* Sync Success Banner */}
                  {syncSuccess && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] p-3 text-xs text-[var(--accent-text)]">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                        <span>
                          <strong>{syncMessage || "Row appended successfully!"}</strong>
                        </span>
                      </div>
                      {hasValidSheetViewUrl && (
                        <a
                          href={sheetViewUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex shrink-0 items-center gap-1 font-medium underline underline-offset-2 hover:text-white"
                        >
                          Open Sheet <ArrowRight className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  )}

                  {/* Sync Error Banner */}
                  {syncError && (
                    <div className="flex items-start gap-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger-text)]">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.5} />
                      <div>
                        <p className="font-medium">Export failed</p>
                        <p className="mt-0.5">{syncError}</p>
                        <button
                          type="button"
                          onClick={() => setShowSettings(true)}
                          className="mt-1 font-medium underline underline-offset-2 hover:text-white"
                        >
                          Open Integration Setup
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Sidebar: Searchable Invoice History (3 cols) */}
          <aside className="flex flex-col lg:col-span-3" aria-labelledby="invoice-history-title">
            <section className="flex h-full min-h-[540px] flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
              <div className="border-b border-[var(--border)] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <History className="h-4 w-4 text-[var(--text-muted)]" strokeWidth={1.5} />
                    <h2 id="invoice-history-title" className="text-sm font-medium text-[var(--text-primary)]">
                      Invoice history
                    </h2>
                    <span className="rounded-md bg-[var(--surface-raised)] px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {filteredInvoiceHistory.length}
                    </span>
                  </div>
                  {filteredInvoiceHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (isHistorySelectMode) {
                          setIsHistorySelectMode(false);
                          setSelectedHistoryIds([]);
                        } else {
                          setSelectedHistoryIds([]);
                          setIsHistorySelectMode(true);
                        }
                      }}
                      className={`text-xs font-medium transition-colors ${
                        isHistorySelectMode
                          ? "text-[var(--accent-text)] hover:text-emerald-300"
                          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {isHistorySelectMode ? "Done" : "Select"}
                    </button>
                  )}
                </div>

                <label className="mt-3 block">
                  <span className="sr-only">Search invoice history</span>
                  <span className="relative block">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" strokeWidth={1.5} />
                    <input
                      type="search"
                      value={historySearch}
                      onChange={(event) => setHistorySearch(event.target.value)}
                      placeholder="Search"
                      className="h-9 w-full rounded-lg border border-[var(--border-strong)] bg-[var(--surface-input)] pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none transition-colors placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:ring-1 focus:ring-[var(--accent)]"
                    />
                  </span>
                </label>

                {(needsReviewCount > 0 || filteredInvoiceHistory.length > 0) && (
                  <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px]">
                    {needsReviewCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => setShowReviewOnly((prev) => !prev)}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-medium transition-colors ${
                          showReviewOnly
                            ? "border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn-text)]"
                            : "border-[var(--border)] bg-[var(--surface-input)] text-[var(--text-muted)] hover:border-[var(--warn-border)] hover:text-[var(--warn-text)]"
                        }`}
                      >
                        <AlertCircle className="h-3 w-3" strokeWidth={1.75} />
                        <span>Needs review ({needsReviewCount})</span>
                      </button>
                    ) : (
                      <span />
                    )}

                    {filteredInvoiceHistory.length > 0 && (
                      <button
                        type="button"
                        onClick={handleExportCsv}
                        title="Export CSV for Excel / QuickBooks / Xero"
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--surface-input)] px-2 py-1 font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                      >
                        <Download className="h-3 w-3" strokeWidth={1.75} />
                        <span>
                          {isHistorySelectMode && selectedHistoryIds.length > 0
                            ? `CSV (${selectedHistoryIds.length})`
                            : "CSV"}
                        </span>
                      </button>
                    )}
                  </div>
                )}

                {(() => {
                  const selectedSavedIds = filteredInvoiceHistory
                    .filter((inv) => selectedHistoryIds.includes(inv.id) && inv.status !== "exported")
                    .map((inv) => inv.id);

                  if (isHistorySelectMode) {
                    return selectedSavedIds.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => requestExportSavedInvoices(selectedSavedIds)}
                        disabled={isSyncing}
                        className="mt-2.5 flex min-h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 text-xs font-medium text-[var(--accent-text)] transition-colors hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.5} />
                        <span>Export selected ({selectedSavedIds.length})</span>
                      </button>
                    ) : null;
                  }

                  return savedFilteredInvoices.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => requestExportSavedInvoices()}
                      disabled={isSyncing}
                      className="mt-3 flex min-h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 text-xs font-medium text-[var(--accent-text)] transition-colors hover:bg-emerald-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isSyncing ? (
                        <>
                          <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                          <span>Exporting...</span>
                        </>
                      ) : (
                        <>
                          <FileSpreadsheet className="h-3.5 w-3.5" strokeWidth={1.5} />
                          <span>Export saved ({savedFilteredInvoices.length})</span>
                        </>
                      )}
                    </button>
                  ) : null;
                })()}

                {isHistorySelectMode && filteredInvoiceHistory.length > 0 && (
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-input)] px-3 py-2 text-xs">
                    <button
                      type="button"
                      onClick={toggleSelectAllHistory}
                      className="font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                    >
                      {allVisibleHistorySelected ? "Deselect all" : "Select all"}
                    </button>
                    <button
                      type="button"
                      disabled={selectedHistoryIds.length === 0 || isDeletingHistory}
                      onClick={() => requestDeleteHistory(selectedHistoryIds)}
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[var(--danger-text)] transition-colors hover:bg-rose-500/15 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 className="h-3 w-3" strokeWidth={1.75} />
                      <span>Delete ({selectedHistoryIds.length})</span>
                    </button>
                  </div>
                )}

                {!extractedData && syncSuccess && (
                  <p role="status" className="mt-2 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-2 text-[11px] text-[var(--accent-text)]">
                    {syncMessage || "Rows exported successfully."}
                  </p>
                )}
                {!extractedData && syncError && (
                  <p role="alert" className="mt-2 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2 text-[11px] text-[var(--danger-text)]">
                    {syncError}
                  </p>
                )}
              </div>

              <div className="max-h-[520px] flex-1 overflow-y-auto overscroll-contain">
                {filteredInvoiceHistory.length === 0 ? (
                  <div className="px-4 py-10 text-center">
                    <p className="text-xs text-[var(--text-muted)]">
                      {normalizedHistorySearch ? "No invoices match this search" : "No invoice history yet"}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border)]">
                    {filteredInvoiceHistory.map((invoice) => {
                      const isSelected = invoiceId === invoice.id;
                      const isChecked = selectedHistoryIds.includes(invoice.id);
                      const vendorLabel = invoice.data?.vendorName || invoice.source_file_name || "Invoice";
                      const rowReview = evaluateInvoiceReview(invoice.data);
                      return (
                        <div
                          key={invoice.id}
                          onClick={isHistorySelectMode ? () => toggleHistorySelection(invoice.id) : undefined}
                          className={`group flex items-center gap-3 border-l-2 px-4 py-3 transition-colors ${
                            isHistorySelectMode ? "cursor-pointer" : ""
                          } ${
                            isHistorySelectMode && isChecked
                              ? "border-l-[var(--accent)] bg-[var(--accent-soft)]"
                              : isSelected && !isHistorySelectMode
                                ? "border-l-[var(--accent)] bg-[var(--surface-raised)]"
                                : "border-l-transparent hover:bg-white/[0.03]"
                          }`}
                        >
                          {isHistorySelectMode && (
                            <span
                              role="checkbox"
                              aria-checked={isChecked}
                              aria-label={`Select ${vendorLabel}`}
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
                                isChecked
                                  ? "border-emerald-400 bg-emerald-500 text-[#0c0d0e]"
                                  : "border-white/25 bg-white/[0.04] group-hover:border-white/45"
                              }`}
                            >
                              {isChecked && <Check className="h-3 w-3" strokeWidth={3} />}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              if (isHistorySelectMode) {
                                e.stopPropagation();
                                toggleHistorySelection(invoice.id);
                              } else {
                                handleLoadInvoice(invoice);
                              }
                            }}
                            className="min-w-0 flex-1 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
                                {rowReview.needsReview && (
                                  <span
                                    title={rowReview.reasons.join(" · ")}
                                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400"
                                  />
                                )}
                                <span className="truncate">{vendorLabel}</span>
                              </p>
                              <span className={`shrink-0 text-[11px] font-medium ${invoice.status === "exported" ? "text-[var(--accent-text)]" : "text-[var(--warn-text)]"}`}>
                                {invoice.status === "exported" ? "Exported" : "Saved"}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-secondary)]">
                              {invoice.data?.invoiceNumber || "No invoice #"}
                            </p>
                            <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                              <span className="truncate font-mono tabular-nums text-[var(--text-muted)]">
                                {invoice.data?.invoiceDate || new Date(invoice.created_at).toLocaleDateString()}
                              </span>
                              <span className="shrink-0 font-mono font-medium tabular-nums text-[var(--text-primary)]">
                                {invoice.data?.currency || "$"}{toFiniteNumber(invoice.data?.totalAmount, 0).toFixed(2)}
                              </span>
                            </div>
                          </button>
                          {!isHistorySelectMode && (
                            <button
                              type="button"
                              aria-label={`Delete ${vendorLabel}`}
                              title="Delete invoice"
                              disabled={isDeletingHistory}
                              onClick={() => requestDeleteHistory([invoice.id])}
                              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[var(--text-muted)] opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 hover:bg-rose-500/15 hover:text-[var(--danger-text)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] disabled:opacity-30"
                            >
                              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </aside>
        </div>
      </main>

      {/* Google Sheets Connection Modal */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex w-full max-w-md flex-col gap-5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-6">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <h3 className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                <FileSpreadsheet className="h-4 w-4 text-[var(--accent-text)]" strokeWidth={1.5} />
                Google Sheets integration
              </h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowSettings(false)}
                className="rounded px-2 py-1 text-xs text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
              >
                Close
              </button>
            </div>

            <div className="flex flex-col gap-4 text-sm text-[var(--text-secondary)]">
              {accountEmail && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-input)] px-3 py-2 text-xs">
                  <span className="text-[var(--text-muted)]">Signed in as</span>
                  <span className="truncate font-medium text-[var(--text-primary)]">{accountEmail}</span>
                </div>
              )}
              {connectionNotice && (
                <p role="status" className={`rounded-lg border p-3 text-xs leading-5 ${connectionNotice.startsWith("Google Sheets is connected") ? "border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]" : "border-[var(--warn-border)] bg-[var(--warn-soft)] text-[var(--warn-text)]"}`}>
                  {connectionNotice}
                </p>
              )}

              {isGoogleConnected ? (
                <div className="rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] p-4">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-text)]" strokeWidth={1.5} />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--text-primary)]">Connected</p>
                      <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Exports append to the Invoices tab.</p>
                      <a href={sheetViewUrl} target="_blank" rel="noreferrer" className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent-text)] underline-offset-4 hover:underline">
                        Open spreadsheet <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-input)] p-4">
                  <p className="text-sm font-medium text-[var(--text-primary)]">Connect once</p>
                  <p className="mt-0.5 text-xs text-[var(--text-secondary)]">Creates a dedicated spreadsheet for this account.</p>
                </div>
              )}

              <a
                href="/api/google/connect"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[var(--text-primary)] px-4 text-sm font-medium text-[#0c0d0e] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.75 3.27-8.1Z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.65l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.15v2.84A11 11 0 0 0 12 23Z" />
                  <path fill="#FBBC05" d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.15a11 11 0 0 0 0 9.9l3.69-2.84Z" />
                  <path fill="#EA4335" d="M12 4.36c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.09 14.97 0 12 0A11 11 0 0 0 2.15 7.05l3.69 2.84C6.71 7.29 9.14 4.36 12 4.36Z" />
                </svg>
                {isGoogleConnected ? "Reconnect Google account" : "Connect Google Sheets"}
              </a>

              <p className="text-center text-[11px] text-[var(--text-muted)]">
                Scoped to the spreadsheet created by DocuAI (`drive.file`).
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Upgrade / Plans Modal */}
      {showUpgradeModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setShowUpgradeModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="upgrade-modal-title"
            className="flex w-full max-w-3xl flex-col gap-5 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-6"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] pb-4">
              <div>
                <h3
                  id="upgrade-modal-title"
                  className="text-base font-medium text-[var(--text-primary)]"
                >
                  Plans & monthly usage
                </h3>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  Free forever for small workflows. Request an upgrade when your team needs higher volume.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close plans modal"
                onClick={() => setShowUpgradeModal(false)}
                className="rounded px-2 py-1 text-xs text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
              >
                Close
              </button>
            </div>

            {upgradeReason && (
              <p role="status" className="rounded-lg border border-[var(--warn-border)] bg-[var(--warn-soft)] px-3.5 py-2.5 text-xs text-[var(--warn-text)]">
                {upgradeReason}
              </p>
            )}

            {billing && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface-input)] px-4 py-3 text-xs">
                <div className="flex items-center gap-4">
                  <div>
                    <span className="text-[var(--text-muted)]">Current plan </span>
                    <span className="font-medium text-[var(--text-primary)]">{billing.planName}</span>
                  </div>
                  <div className="font-mono tabular-nums text-[var(--text-secondary)]">
                    {billing.used} / {billing.limit} used ({billing.periodMonth})
                  </div>
                </div>
                <div className="font-mono tabular-nums text-[var(--accent-text)]">
                  ~{billing.minutesSaved || 0} min saved this month
                </div>
              </div>
            )}

            {upgradeNotice && (
              <p role="status" className="rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-xs text-[var(--accent-text)]">
                {upgradeNotice}
              </p>
            )}
            {upgradeError && (
              <p role="alert" className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]">
                {upgradeError}
              </p>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {(billing?.plans || []).map((plan) => {
                const isCurrent = billing?.plan === plan.id;
                const isPending = billing?.pendingRequest?.requested_plan === plan.id;
                return (
                  <div
                    key={plan.id}
                    className={`flex flex-col justify-between rounded-lg border p-4 ${
                      isCurrent
                        ? "border-[var(--accent-border)] bg-[var(--surface-raised)]"
                        : "border-[var(--border)] bg-[var(--surface-input)]"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-medium text-[var(--text-primary)]">{plan.name}</h4>
                        {isCurrent && (
                          <span className="text-[11px] font-medium text-[var(--accent-text)]">Current</span>
                        )}
                      </div>
                      <p className="mt-2 font-mono text-2xl font-medium tabular-nums text-[var(--text-primary)]">
                        ${plan.monthlyPriceUsd}
                        <span className="ml-1 font-sans text-xs font-normal text-[var(--text-muted)]">/month</span>
                      </p>
                      <ul className="mt-4 space-y-2 text-xs text-[var(--text-secondary)]">
                        {plan.features.map((feature) => (
                          <li key={feature} className="flex items-start gap-2">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" strokeWidth={1.5} />
                            <span>{feature}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="mt-5">
                      {isCurrent ? (
                        <button
                          type="button"
                          disabled
                          className="min-h-9 w-full rounded-lg border border-[var(--border)] bg-transparent text-xs font-medium text-[var(--text-muted)]"
                        >
                          Active plan
                        </button>
                      ) : plan.id === "free" ? (
                        <button
                          type="button"
                          disabled
                          className="min-h-9 w-full rounded-lg border border-[var(--border)] bg-transparent text-xs font-medium text-[var(--text-muted)]"
                        >
                          Included
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={upgradeSubmitting || isPending}
                          onClick={() => handleRequestUpgrade(plan.id)}
                          className="min-h-9 w-full rounded-lg bg-[var(--text-primary)] text-xs font-medium text-[#0c0d0e] transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isPending
                            ? "Request pending"
                            : upgradeSubmitting
                            ? "Submitting..."
                            : `Request ${plan.name}`}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {confirmDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          onClick={() => setConfirmDialog(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-dialog-title"
            className="flex w-full max-w-sm flex-col gap-4 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-5"
            onClick={(event) => event.stopPropagation()}
          >
            <div>
              <h3
                id="confirm-dialog-title"
                className="text-sm font-medium text-[var(--text-primary)]"
              >
                {confirmDialog.title}
              </h3>
              <p className="mt-1.5 text-xs leading-5 text-[var(--text-secondary)]">
                {confirmDialog.message}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] pt-3">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="min-h-9 rounded-lg border border-[var(--border-strong)] bg-transparent px-3.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:bg-[var(--surface-raised)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmDialog.onConfirm;
                  setConfirmDialog(null);
                  action?.();
                }}
                className={`min-h-9 rounded-lg px-3.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  confirmDialog.tone === "danger"
                    ? "border border-[var(--danger-border)] bg-rose-500/20 text-[var(--danger-text)] hover:bg-rose-500/30"
                    : confirmDialog.tone === "warning"
                    ? "border border-[var(--warn-border)] bg-amber-500/20 text-[var(--warn-text)] hover:bg-amber-500/30"
                    : "bg-[var(--text-primary)] text-[#0c0d0e] hover:bg-white"
                }`}
              >
                {confirmDialog.confirmLabel || "Confirm"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
