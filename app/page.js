"use client";

import { useState, useRef, useEffect } from "react";
import {
  FileSpreadsheet,
  Sparkles,
  UploadCloud,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Settings,
  RefreshCw,
  FileText,
  Trash2,
  Plus,
  ArrowRight,
  ShieldCheck,
  Zap,
  LogOut,
  History,
  Search,
} from "lucide-react";
import { createClient as createSupabaseClient } from "@/lib/supabase/client";
import {
  addInvoiceItem,
  deleteInvoiceItem,
  recalculateInvoiceTotals,
  toFiniteNumber,
  updateInvoiceItem,
} from "@/lib/invoice";

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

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
  const [isDuplicate, setIsDuplicate] = useState(false);
  const [duplicateOfId, setDuplicateOfId] = useState(null);
  const [approveDuplicate, setApproveDuplicate] = useState(false);
  const [extractError, setExtractError] = useState(null);
  const [batchFiles, setBatchFiles] = useState([]);
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);
  const [batchProgress, setBatchProgress] = useState({ completed: 0, failed: 0, total: 0 });
  const [batchResults, setBatchResults] = useState([]);

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncSuccess, setSyncSuccess] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [syncError, setSyncError] = useState(null);

  // Settings modal & Google Sheets connection
  const [showSettings, setShowSettings] = useState(false);
  const [sheetViewUrl, setSheetViewUrl] = useState("");
  const [isGoogleConnected, setIsGoogleConnected] = useState(false);
  const [connectionNotice, setConnectionNotice] = useState("");
  const [accountError, setAccountError] = useState("");
  const [invoiceHistory, setInvoiceHistory] = useState([]);
  const [historySearch, setHistorySearch] = useState("");

  const fileInputRef = useRef(null);
  const hasValidSheetViewUrl = isValidHttpUrl(sheetViewUrl);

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
        const [settingsResponse, invoicesResponse] = await Promise.all([
          fetch("/api/settings"),
          fetch("/api/invoices"),
        ]);
        const settingsJson = await settingsResponse.json();
        const invoicesJson = await invoicesResponse.json();

        if (!settingsResponse.ok) throw new Error(settingsJson.error || "Could not load account settings.");
        if (!invoicesResponse.ok) throw new Error(invoicesJson.error || "Could not load invoice history.");

        setSheetViewUrl(settingsJson.settings.sheetViewUrl || "");
        setIsGoogleConnected(Boolean(settingsJson.settings.connected));
        setInvoiceHistory(invoicesJson.invoices || []);
      } catch (error) {
        setAccountError(error.message || "Could not load account data.");
      }
    };

    loadAccountData();
  }, []);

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

  const handleSignOut = async () => {
    await createSupabaseClient().auth.signOut();
    window.location.assign("/login");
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
        setFilePreview(result);
        setBase64Data(result);
        setMimeType(uploadedFile.type || "image/jpeg");
      })
      .catch((error) => {
        setExtractError(error.message);
      });
  };

  // 1-Click Load Sample Invoice
  const handleLoadSample = async (sampleType = "vanguard") => {
    try {
      setExtractError(null);
      clearSyncStatus();
      setExtractedData(null);
      setInvoiceId(null);

      if (sampleType === "vanguard") {
        const response = await fetch("/samples/invoice-vanguard.png");
        const blob = await response.blob();
        const reader = new FileReader();
        reader.onload = () => {
          setFile({
            name: "invoice-vanguard-agency.png",
            size: blob.size,
            type: "image/png",
          });
          setFilePreview(reader.result);
          setBase64Data(reader.result);
          setMimeType("image/png");
        };
        reader.readAsDataURL(blob);
      } else {
        const response = await fetch("/samples/invoice-hardware.svg");
        const svgText = await response.text();

        const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
        const url = URL.createObjectURL(blob);

        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement("canvas");
          canvas.width = 800;
          canvas.height = 1000;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0);

          const pngDataUrl = canvas.toDataURL("image/png");
          setFile({
            name: "invoice-dell-sample.png",
            size: 142800,
            type: "image/png",
          });
          setFilePreview(pngDataUrl);
          setBase64Data(pngDataUrl);
          setMimeType("image/png");
          URL.revokeObjectURL(url);
        };
        img.src = url;
      }
    } catch (err) {
      console.error("Failed to load sample:", err);
      setExtractError("Could not load sample invoice.");
    }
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
        setIsDuplicate(true);
        setDuplicateOfId(existing?.id || null);
        setApproveDuplicate(false);
        setExtractError("Duplicate skipped — this exact file already exists in your invoice history.");
        await refreshInvoiceHistory();
        return;
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to parse document");
      }

      setExtractStep("Applying JSON schema validation...");
      await new Promise((r) => setTimeout(r, 300));

      setExtractedData(json.data);
      setInvoiceId(json.invoiceId);
      setIsDuplicate(Boolean(json.isDuplicate));
      setDuplicateOfId(json.duplicateOfId || null);
      setApproveDuplicate(false);
      await refreshInvoiceHistory();
    } catch (err) {
      setExtractError(err.message);
    } finally {
      setIsExtracting(false);
      setExtractStep("");
    }
  };

  // Call Google Sheets Sync API
  const handleSyncToSheet = async () => {
    if (!extractedData || !invoiceId) return;

    setIsSyncing(true);
    setSyncError(null);
    setSyncSuccess(false);
    setSyncMessage("");

    try {
      const res = await fetch("/api/sync-sheet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data: extractedData,
          invoiceId,
          approveDuplicate,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to append to Google Sheet");
      }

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

  const handleBatchExtract = async () => {
    if (batchFiles.length === 0 || isBatchProcessing) return;

    setIsBatchProcessing(true);
    setExtractError(null);
    setSyncError(null);
    setSyncSuccess(false);
    setSyncMessage("");

    const validFiles = batchFiles.filter((uploadedFile) => uploadedFile.size <= MAX_UPLOAD_BYTES);
    const oversizedFiles = batchFiles.filter((uploadedFile) => uploadedFile.size > MAX_UPLOAD_BYTES);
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
              mimeType: uploadedFile.type === "image/gif" ? "image/gif" : "image/jpeg",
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
            return;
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
    await refreshInvoiceHistory();
  };

  const handleBatchSyncToSheet = async () => {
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
        body: JSON.stringify({ invoiceIds }),
      });
      const json = await response.json();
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
    clearSyncStatus();
  };

  const handleTaxChange = (value) => {
    setExtractedData((prev) =>
      prev ? recalculateInvoiceTotals({ ...prev, tax: value }) : prev
    );
    clearSyncStatus();
  };

  const handleUpdateItem = (index, field, value) => {
    setExtractedData((prev) =>
      prev ? updateInvoiceItem(prev, index, field, value) : prev
    );
    clearSyncStatus();
  };

  const handleDeleteItem = (index) => {
    setExtractedData((prev) => (prev ? deleteInvoiceItem(prev, index) : prev));
    clearSyncStatus();
  };

  const handleAddItem = () => {
    setExtractedData((prev) => (prev ? addInvoiceItem(prev) : prev));
    clearSyncStatus();
  };

  const handleLoadInvoice = (invoice) => {
    setInvoiceId(invoice.id);
    setIsDuplicate(Boolean(invoice.is_duplicate));
    setDuplicateOfId(invoice.duplicate_of_id || null);
    setApproveDuplicate(false);
    setExtractedData(invoice.data);
    setFile({ name: invoice.source_file_name, size: 0, type: "" });
    setFilePreview(null);
    setBase64Data(null);
    setMimeType(null);
    setExtractError(null);
    clearSyncStatus();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const normalizedHistorySearch = historySearch.trim().toLowerCase();
  const filteredInvoiceHistory = normalizedHistorySearch
    ? invoiceHistory.filter((invoice) => {
        const searchable = [
          invoice.source_file_name,
          invoice.status,
          invoice.data?.vendorName,
          invoice.data?.invoiceNumber,
          invoice.data?.invoiceDate,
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

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100 font-sans">
      {/* Top Header */}
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-gradient-to-tr from-indigo-500 to-cyan-400 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <FileSpreadsheet className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-bold text-lg tracking-tight text-white">
                  DocuAI
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full font-mono font-medium bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  Gemini Flash + Sheets
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden sm:block">
                AI Document Intelligence & Autonomous Workflow Pipeline
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {hasValidSheetViewUrl && (
              <a
                href={sheetViewUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20 transition-colors"
              >
                <span>Live Google Sheet</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}

            <button
              onClick={() => setShowSettings(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700 transition-colors"
            >
              <Settings className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Integration Setup</span>
            </button>
            <button
              onClick={handleSignOut}
              aria-label="Sign out"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:bg-slate-700 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col gap-8">
        {accountError && (
          <div role="alert" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
            {accountError} Check that the account data migration has been applied in Supabase.
          </div>
        )}

        {/* Hero Notice */}
        <div className="rounded-2xl bg-gradient-to-r from-indigo-950/60 via-slate-900 to-cyan-950/40 border border-indigo-500/20 p-5 sm:p-6 shadow-xl relative overflow-hidden">
          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-indigo-400 mb-2">
                <Sparkles className="h-4 w-4" /> Client Showcase Demo
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                Automated Invoice & Receipt Parsing to Google Sheets
              </h1>
              <p className="text-sm text-slate-300 max-w-2xl mt-1">
                Eliminate manual data entry. Extract high-accuracy line items,
                tax, invoice metadata with Gemini Flash, and stream
                structured rows directly into client spreadsheets in 2 seconds.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start md:self-center">
              <button
                onClick={() => handleLoadSample("vanguard")}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl font-medium text-xs sm:text-sm bg-gradient-to-r from-indigo-500 to-cyan-500 hover:from-indigo-600 hover:to-cyan-600 text-white shadow-lg shadow-indigo-500/25 transition-all transform active:scale-95 cursor-pointer"
              >
                <Zap className="h-4 w-4 text-amber-300" />
                <span>Sample 1: AI Agency Invoice</span>
              </button>
              <button
                onClick={() => handleLoadSample("dell")}
                className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl font-medium text-xs sm:text-sm bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition-all transform active:scale-95 cursor-pointer"
              >
                <FileText className="h-4 w-4 text-cyan-400" />
                <span>Sample 2: Dell Hardware</span>
              </button>
            </div>
          </div>
        </div>

        {/* Split Screen Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Document Upload & Preview (4 cols) */}
          <div className="lg:col-span-4 flex flex-col gap-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-2">
                  <FileText className="h-4 w-4 text-indigo-400" />
                  1. Source Document
                </h2>
                {file && (
                  <button
                    onClick={() => {
                      setFile(null);
                      setFilePreview(null);
                      setBase64Data(null);
                      setMimeType(null);
                      setExtractedData(null);
                      setInvoiceId(null);
                      setExtractError(null);
                      clearSyncStatus();
                    }}
                    className="text-xs text-slate-400 hover:text-rose-400 transition-colors"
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
                  className="border-2 border-dashed border-slate-700 hover:border-indigo-500/60 rounded-xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-all bg-slate-950/50 hover:bg-slate-800/30 group min-h-[320px]"
                >
                  <div className="h-12 w-12 rounded-full bg-indigo-500/10 flex items-center justify-center text-indigo-400 mb-4 group-hover:scale-110 transition-transform">
                    <UploadCloud className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-medium text-slate-200 mb-1">
                    Drag & drop one or thousands of invoices here
                  </p>
                  <p className="text-xs text-slate-500 mb-4">
                    Supports JPG, PNG, WEBP, or PDF (max 4 MB)
                  </p>
                  <button
                    type="button"
                    className="px-3.5 py-1.5 rounded-lg text-xs font-medium bg-slate-800 text-slate-300 border border-slate-700 hover:bg-slate-700 transition-colors"
                  >
                    Browse Files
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
                <div className="flex flex-col gap-3">
                  <div className="relative rounded-xl overflow-hidden border border-slate-800 bg-slate-950 max-h-[380px] flex items-center justify-center p-2">
                    {filePreview && mimeType === "application/pdf" ? (
                      <iframe
                        src={filePreview}
                        title="Uploaded PDF Invoice"
                        className="w-full h-[360px] rounded bg-white"
                      />
                    ) : filePreview ? (
                      <img
                        src={filePreview}
                        alt="Uploaded Invoice"
                        className="max-h-[360px] w-auto object-contain rounded shadow"
                      />
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-400 px-1">
                    <span className="truncate max-w-[200px] font-medium text-slate-300">
                      {file?.name || "Document"}
                    </span>
                    <span>
                      {file?.size
                        ? `${(file.size / 1024).toFixed(1)} KB`
                        : "Ready"}
                    </span>
                  </div>

                  {/* Extract Button */}
                  {base64Data ? (
                    <button
                      onClick={handleExtract}
                      disabled={isExtracting}
                      className="w-full mt-2 py-3 px-4 rounded-xl font-semibold text-sm bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      {isExtracting ? (
                        <>
                          <RefreshCw className="h-4 w-4 animate-spin text-white" />
                          <span>Processing...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4 text-amber-300" />
                          <span>Extract Data with Gemini</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <p className="rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-center text-xs text-slate-500">
                      Review the saved fields on the right, or upload a new document.
                    </p>
                  )}
                </div>
              ) : batchFiles.length > 0 ? (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-slate-950/60 px-4 py-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-100">{batchFiles.length} invoices queued</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {batchProgress.completed} completed · {batchProgress.failed} failed
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setBatchFiles([]);
                        setBatchResults([]);
                        setBatchProgress({ completed: 0, failed: 0, total: 0 });
                      }}
                      className="text-xs text-slate-400 hover:text-rose-400"
                    >
                      Clear batch
                    </button>
                  </div>

                  {batchProgress.total > 0 && (
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full bg-indigo-500 transition-all"
                        style={{ width: `${((batchProgress.completed + batchProgress.failed) / batchProgress.total) * 100}%` }}
                      />
                    </div>
                  )}

                  <div className="max-h-[300px] space-y-2 overflow-y-auto">
                    {batchFiles.slice(0, 100).map((uploadedFile, index) => {
                      const result = batchResults.find((item) => item.name === uploadedFile.name);
                      return (
                        <div key={`${uploadedFile.name}-${index}`} className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2">
                          <span className="min-w-0 truncate text-xs text-slate-300">{uploadedFile.name}</span>
                          <span className={`shrink-0 text-[11px] ${result?.status === "completed" ? "text-emerald-300" : result?.status === "failed" ? "text-rose-300" : "text-slate-500"}`}>
                            {result?.status === "completed" ? "Completed" : result?.status === "failed" ? "Failed" : "Queued"}
                          </span>
                        </div>
                      );
                    })}
                    {batchFiles.length > 100 && (
                      <p className="text-center text-xs text-slate-500">+{batchFiles.length - 100} more files</p>
                    )}
                  </div>

                  {batchResults.length > 0 && batchResults.some((result) => result.status === "failed") && (
                    <p className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                      {batchResults.filter((result) => result.status === "failed").length} file(s) failed. Keep the files and retry extraction.
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={handleBatchExtract}
                    disabled={isBatchProcessing}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isBatchProcessing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4 text-amber-300" />}
                    {isBatchProcessing ? "Processing batch..." : "Extract all invoices"}
                  </button>

                  {batchResults.some((result) => result.status === "completed") && (
                    <button
                      type="button"
                      onClick={handleBatchSyncToSheet}
                      disabled={isSyncing}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-200 transition hover:bg-emerald-500/15 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isSyncing ? <RefreshCw className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
                      {isSyncing ? "Exporting batch..." : "Export completed rows to Sheets"}
                    </button>
                  )}
                </div>
              ) : null}

              {/* Status Indicator */}
              {isExtracting && (
                <div className="mt-4 p-3 rounded-xl bg-indigo-950/40 border border-indigo-800/50 text-xs text-indigo-300 flex items-center gap-2 animate-pulse">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin flex-shrink-0" />
                  <span>{extractStep}</span>
                </div>
              )}

              {/* Error Message */}
              {extractError && (
                <div className="mt-4 p-3 rounded-xl bg-rose-950/40 border border-rose-800/50 text-xs text-rose-300 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Extraction Failed</p>
                    <p className="mt-0.5">{extractError}</p>
                  </div>
                </div>
              )}
            </div>

            {/* Quick Specs Card */}
            <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-4 text-xs text-slate-400 flex flex-col gap-2">
              <span className="font-semibold text-slate-300 flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-emerald-400" /> Enterprise
                Ready Pipeline
              </span>
              <p>
                Uses Gemini Flash native structured JSON schema mode,
                guaranteeing 100% type safety and eliminating regex parsing
                errors.
              </p>
            </div>
          </div>

          {/* Center Column: Extracted Structured Data & Sync (5 cols) */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-sm min-h-[480px] flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-800">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-slate-200">
                      2. Structured Intelligence & Google Sheets Sync
                    </h2>
                    {extractedData && (
                      <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        Ready to Export
                      </span>
                    )}
                  </div>

                  {extractedData && (
                    <button
                      onClick={handleAddItem}
                      className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:text-indigo-300 transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Row</span>
                    </button>
                  )}
                </div>

                {!extractedData ? (
                  <div className="flex flex-col items-center justify-center py-20 text-center px-4">
                    <div className="h-16 w-16 rounded-2xl bg-slate-800/50 border border-slate-700/50 flex items-center justify-center text-slate-500 mb-4">
                      <FileSpreadsheet className="h-8 w-8" />
                    </div>
                    <h3 className="text-base font-semibold text-slate-300">
                      No Data Extracted Yet
                    </h3>
                    <p className="text-xs text-slate-500 max-w-sm mt-1">
                      Load the sample invoice or upload your own file on the left,
                      then click &quot;Extract Data with Gemini&quot; to see real-time
                      structured outputs.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col gap-5">
                    {/* Key Metadata Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-2.5">
                        <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                          Vendor Name
                        </label>
                        <input
                          type="text"
                          value={extractedData.vendorName || ""}
                          onChange={(e) =>
                            handleUpdateMetadata("vendorName", e.target.value)
                          }
                          className="w-full bg-transparent text-xs font-semibold text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 rounded px-1"
                        />
                      </div>

                      <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-2.5">
                        <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                          Invoice #
                        </label>
                        <input
                          type="text"
                          value={extractedData.invoiceNumber || ""}
                          onChange={(e) =>
                            handleUpdateMetadata("invoiceNumber", e.target.value)
                          }
                          className="w-full bg-transparent text-xs font-semibold text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 rounded px-1"
                        />
                      </div>

                      <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-2.5">
                        <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                          Invoice Date
                        </label>
                        <input
                          type="text"
                          value={extractedData.invoiceDate || ""}
                          onChange={(e) =>
                            handleUpdateMetadata("invoiceDate", e.target.value)
                          }
                          className="w-full bg-transparent text-xs font-semibold text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 rounded px-1"
                        />
                      </div>

                      <div className="bg-slate-950/60 border border-slate-800 rounded-xl p-2.5">
                        <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                          Payment Method
                        </label>
                        <input
                          type="text"
                          value={extractedData.paymentMethod ?? ""}
                          placeholder="Credit Card"
                          onChange={(e) =>
                            handleUpdateMetadata("paymentMethod", e.target.value)
                          }
                          className="w-full bg-transparent text-xs font-semibold text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 rounded px-1"
                        />
                      </div>
                    </div>

                    {/* Line Items Table */}
                    <div className="border border-slate-800 rounded-xl overflow-hidden bg-slate-950/40">
                      <div className="max-h-[220px] overflow-y-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-800/80 text-slate-300 sticky top-0 uppercase text-[10px] font-semibold tracking-wider">
                            <tr>
                              <th className="py-2 px-3">Description</th>
                              <th className="py-2 px-2 text-center w-14">Qty</th>
                              <th className="py-2 px-2 text-right w-24">Price</th>
                              <th className="py-2 px-2 text-right w-24">Total</th>
                              <th className="py-2 px-2 w-8"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60">
                            {extractedData.items?.map((item, idx) => (
                              <tr
                                key={idx}
                                className="hover:bg-slate-800/30 transition-colors"
                              >
                                <td className="py-2 px-3">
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
                                    className="w-full bg-transparent text-slate-200 focus:outline-none focus:ring-1 focus:ring-indigo-500 rounded px-1"
                                  />
                                </td>
                                <td className="py-2 px-2 text-center">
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
                                    className="w-12 bg-transparent text-center text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500 rounded"
                                  />
                                </td>
                                <td className="py-2 px-2 text-right">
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
                                    className="w-20 bg-transparent text-right text-slate-300 focus:outline-none focus:ring-1 focus:ring-indigo-500 rounded"
                                  />
                                </td>
                                <td className="py-2 px-2 text-right font-medium text-emerald-400">
                                  ${parseFloat(item.total || 0).toFixed(2)}
                                </td>
                                <td className="py-2 px-1 text-center">
                                  <button
                                    onClick={() => handleDeleteItem(idx)}
                                    className="text-slate-500 hover:text-rose-400 transition-colors"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* Financial Totals Row */}
                    <div className="flex flex-wrap items-center justify-between bg-slate-950/80 border border-slate-800 rounded-xl p-3 text-xs gap-3">
                      <div className="flex flex-wrap items-center gap-4 text-slate-400">
                        <div>
                          Subtotal:{" "}
                          <span className="text-slate-200 font-semibold">
                            ${toFiniteNumber(extractedData.subtotal, 0).toFixed(2)}
                          </span>
                        </div>
                        <label className="flex items-center gap-1.5">
                          <span>Tax: $</span>
                          <input
                            type="number"
                            step="0.01"
                            value={extractedData.tax ?? 0}
                            onChange={(e) => handleTaxChange(e.target.value)}
                            className="w-20 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-right text-slate-200 font-semibold focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          />
                        </label>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="text-slate-400 uppercase text-[10px] font-bold">
                          Total Amount:
                        </span>
                        <span className="text-base font-bold text-emerald-400">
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
                <div className="mt-6 pt-4 border-t border-slate-800 flex flex-col gap-3">
                  <button
                    onClick={isGoogleConnected ? handleSyncToSheet : () => setShowSettings(true)}
                    disabled={isSyncing || !invoiceId}
                    className="w-full py-3.5 px-6 rounded-xl font-bold text-sm bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white shadow-lg shadow-emerald-500/25 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {isSyncing ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin text-white" />
                        <span>Syncing to Google Sheets...</span>
                      </>
                    ) : (
                      <>
                        <FileSpreadsheet className="h-4 w-4" />
                        <span>{isGoogleConnected ? "🚀 Append Row to Google Sheet" : "Connect Google Sheets to Export"}</span>
                      </>
                    )}
                  </button>

                  {/* Sync Success Banner */}
                  {syncSuccess && (
                    <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-800/60 text-xs text-emerald-300 flex items-center justify-between animate-fadeIn">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        <span>
                          <strong>
                            {syncMessage || "Row appended successfully!"}
                          </strong>{" "}
                          The Google Sheet has been updated in real-time.
                        </span>
                      </div>
                      {hasValidSheetViewUrl && (
                        <a
                          href={sheetViewUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-semibold underline text-emerald-200 hover:text-white"
                        >
                          Check Sheet <ArrowRight className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  )}

                  {/* Sync Error Banner */}
                  {syncError && (
                    <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-800/60 text-xs text-rose-300 flex items-start gap-2">
                      <AlertCircle className="h-4 w-4 flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="font-semibold">Sync Failed</p>
                        <p className="mt-0.5">{syncError}</p>
                        <button
                          onClick={() => setShowSettings(true)}
                          className="underline mt-1 font-medium text-rose-200 hover:text-white"
                        >
                          Open Integration Setup to connect Google Sheets
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right Sidebar: Searchable Invoice History (3 cols) */}
          <aside className="lg:col-span-3 lg:sticky lg:top-24 lg:self-start" aria-labelledby="invoice-history-title">
            <section className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80 shadow-sm">
              <div className="border-b border-slate-800 px-4 py-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-indigo-400/20 bg-indigo-400/10 text-indigo-300">
                      <History className="h-4 w-4" />
                    </span>
                    <div>
                      <h2 id="invoice-history-title" className="text-sm font-semibold text-white">Invoice history</h2>
                      <p className="text-[11px] text-slate-500">{invoiceHistory.length} saved records</p>
                    </div>
                  </div>
                  <span className="rounded-full border border-slate-700 bg-slate-950/60 px-2 py-1 text-[10px] font-medium text-slate-400">
                    {filteredInvoiceHistory.length}
                  </span>
                </div>

                <label className="mt-3 block">
                  <span className="sr-only">Search invoice history</span>
                  <span className="relative block">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                    <input
                      type="search"
                      value={historySearch}
                      onChange={(event) => setHistorySearch(event.target.value)}
                      placeholder="Search vendor, invoice, status..."
                      className="h-10 w-full rounded-lg border border-slate-700 bg-slate-950/70 pl-9 pr-3 text-xs text-slate-100 placeholder:text-slate-600 outline-none transition focus:border-indigo-500/70 focus:ring-2 focus:ring-indigo-500/20"
                    />
                  </span>
                </label>
              </div>

              <div className="h-[calc(100vh-15rem)] min-h-[420px] max-h-[620px] overflow-y-auto overscroll-contain">
                {filteredInvoiceHistory.length === 0 ? (
                  <div className="px-4 py-8 text-center">
                    <p className="text-xs text-slate-500">
                      {normalizedHistorySearch ? "No invoices match this search." : "No invoice history yet."}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/80">
                    {filteredInvoiceHistory.map((invoice) => (
                      <button
                        key={invoice.id}
                        type="button"
                        onClick={() => handleLoadInvoice(invoice)}
                        className="block w-full px-4 py-3 text-left transition hover:bg-slate-800/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-400"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="min-w-0 truncate text-xs font-semibold text-slate-100">
                            {invoice.data?.vendorName || invoice.source_file_name || "Invoice"}
                          </p>
                          <span className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-medium ${invoice.status === "exported" ? "bg-emerald-500/10 text-emerald-300" : "bg-amber-500/10 text-amber-200"}`}>
                            {invoice.status === "exported" ? "Exported" : "Saved"}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[11px] text-slate-500">
                          {invoice.data?.invoiceNumber || "No invoice number"}
                        </p>
                        <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate text-slate-500">
                            {invoice.data?.invoiceDate || new Date(invoice.created_at).toLocaleDateString()}
                          </span>
                          <span className="shrink-0 font-semibold text-slate-200">
                            {invoice.data?.currency || ""}{toFiniteNumber(invoice.data?.totalAmount, 0).toFixed(2)}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </aside>
        </div>

        {/* Technical Architecture Section */}
        <div className="border border-slate-800 rounded-2xl bg-slate-900/40 p-6">
          <h3 className="text-sm font-bold text-slate-200 uppercase tracking-wider mb-4 flex items-center gap-2">
            <Zap className="h-4 w-4 text-amber-400" />
            Under The Hood: 3-Step Serverless Architecture
          </h3>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 flex flex-col gap-2">
              <div className="text-xs font-mono text-indigo-400 font-semibold">
                STEP 01
              </div>
              <h4 className="text-sm font-semibold text-white">
                Multimodal Ingestion
              </h4>
              <p className="text-xs text-slate-400 leading-relaxed">
                Accepts raw PDFs, PNGs, and scanned mobile photos. Preprocessed
                in-memory with zero local file persistence for full privacy.
              </p>
            </div>

            <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 flex flex-col gap-2">
              <div className="text-xs font-mono text-cyan-400 font-semibold">
                STEP 02
              </div>
              <h4 className="text-sm font-semibold text-white">
                Gemini Flash Extraction
              </h4>
              <p className="text-xs text-slate-400 leading-relaxed">
                Executes sub-2-second OCR and schema validation using structured
                JSON output mode. Accurately extracts line items, tax, and currency.
              </p>
            </div>

            <div className="bg-slate-900/90 border border-slate-800 rounded-xl p-4 flex flex-col gap-2">
              <div className="text-xs font-mono text-emerald-400 font-semibold">
                STEP 03
              </div>
              <h4 className="text-sm font-semibold text-white">
                Native Google Sheets API
              </h4>
              <p className="text-xs text-slate-400 leading-relaxed">
                Next.js server-side proxy pushes payload directly to Google Apps
                Script Web App, bypassing browser CORS and formatting the target
                spreadsheet instantly.
              </p>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-800 bg-slate-950 py-6 text-center text-xs text-slate-500">
        <p>
          DocuAI Portfolio Demo • Created by{" "}
          <span className="text-slate-300 font-medium">Nick T.</span> for Upwork
          Enterprise & Automation Clients
        </p>
      </footer>

      {/* Google Sheets Connection Modal */}
      {showSettings && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl flex flex-col gap-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Settings className="h-5 w-5 text-indigo-400" />
                <h3 className="font-bold text-base text-white">
                  Google Sheets Integration
                </h3>
              </div>
              <button
                onClick={() => setShowSettings(false)}
                className="text-slate-400 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>

            <div className="flex flex-col gap-4 text-sm text-slate-300">
              {connectionNotice && (
                <p role="status" className={`rounded-xl border p-3 text-xs leading-5 ${connectionNotice.startsWith("Google Sheets is connected") ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200" : "border-amber-500/30 bg-amber-500/10 text-amber-100"}`}>
                  {connectionNotice}
                </p>
              )}

              {isGoogleConnected ? (
                <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
                    <div className="min-w-0">
                      <p className="font-semibold text-white">Your Google Sheet is ready</p>
                      <p className="mt-1 text-xs leading-5 text-slate-400">DocuAI created a private invoice spreadsheet in your Google Drive. New exports append as rows in the Invoices tab.</p>
                      <a href={sheetViewUrl} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 underline-offset-4 hover:text-emerald-200 hover:underline">
                        Open my spreadsheet <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-slate-800 bg-slate-950/60 p-4">
                  <p className="font-semibold text-white">One-time setup</p>
                  <p className="mt-1 text-xs leading-5 text-slate-400">Connect your Google account once. DocuAI will create a spreadsheet with the invoice columns and append each future export automatically.</p>
                </div>
              )}

              <a
                href="/api/google/connect"
                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-slate-900 shadow-lg transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.75 3.27-8.1Z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.65l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.15v2.84A11 11 0 0 0 12 23Z" />
                  <path fill="#FBBC05" d="M5.84 14.11a6.6 6.6 0 0 1 0-4.22V7.05H2.15a11 11 0 0 0 0 9.9l3.69-2.84Z" />
                  <path fill="#EA4335" d="M12 4.36c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.09 14.97 0 12 0A11 11 0 0 0 2.15 7.05l3.69 2.84C6.71 7.29 9.14 4.36 12 4.36Z" />
                </svg>
                {isGoogleConnected ? "Reconnect Google account" : "Create my Google Sheet"}
              </a>

              <p className="text-center text-[11px] leading-5 text-slate-500">DocuAI can create and update only the spreadsheet it creates for you. It does not access other Drive files.</p>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-slate-800 pt-4">
              <button
                onClick={() => setShowSettings(false)}
                className="min-h-10 rounded-xl px-4 text-xs font-medium text-slate-400 transition-colors hover:text-white"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
