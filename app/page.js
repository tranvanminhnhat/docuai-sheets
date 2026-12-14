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
  Copy,
  Check,
  ArrowRight,
  ShieldCheck,
  Zap,
} from "lucide-react";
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
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

const APPS_SCRIPT_CODE = `function doPost(e) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
    
    // Auto-create headers if empty
    if (sheet.getLastRow() === 0) {
      sheet.appendRow([
        "Timestamp",
        "Vendor Name",
        "Invoice Number",
        "Invoice Date",
        "Total Amount",
        "Currency",
        "Tax",
        "Subtotal",
        "Payment Method",
        "Item Count",
        "Items Breakdown"
      ]);
      sheet.getRange(1, 1, 1, 11).setFontWeight("bold").setBackground("#f1f5f9");
    }
    
    var data = JSON.parse(e.postData.contents);
    var itemsSummary = "";
    if (data.items && Array.isArray(data.items)) {
      itemsSummary = data.items.map(function(item) {
        return (item.description || "") + " (x" + (item.quantity || 1) + " = " + (item.total || 0) + ")";
      }).join("; ");
    }
    
    sheet.appendRow([
      new Date().toISOString(),
      data.vendorName || "N/A",
      data.invoiceNumber || "N/A",
      data.invoiceDate || "N/A",
      data.totalAmount || 0,
      data.currency || "USD",
      data.tax || 0,
      data.subtotal || 0,
      data.paymentMethod || "N/A",
      data.items ? data.items.length : 0,
      itemsSummary
    ]);
    
    return ContentService.createTextOutput(JSON.stringify({ status: "success" }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ status: "error", message: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}`;

export default function Home() {
  // State
  const [file, setFile] = useState(null);
  const [filePreview, setFilePreview] = useState(null);
  const [base64Data, setBase64Data] = useState(null);
  const [mimeType, setMimeType] = useState(null);

  const [isExtracting, setIsExtracting] = useState(false);
  const [extractStep, setExtractStep] = useState("");
  const [extractedData, setExtractedData] = useState(null);
  const [extractError, setExtractError] = useState(null);

  const [isSyncing, setIsSyncing] = useState(false);
  const [syncSuccess, setSyncSuccess] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [syncError, setSyncError] = useState(null);

  // Settings Modal & Webhook
  const [showSettings, setShowSettings] = useState(false);
  const [customWebhookUrl, setCustomWebhookUrl] = useState("");
  const [sheetViewUrl, setSheetViewUrl] = useState("");
  const [copiedCode, setCopiedCode] = useState(false);

  const fileInputRef = useRef(null);
  const hasValidSheetViewUrl = isValidHttpUrl(sheetViewUrl);

  // Load custom webhook from localStorage on mount
  useEffect(() => {
    const saved = localStorage.getItem("docuai_webhook_url");
    if (saved) setCustomWebhookUrl(saved);
    const savedSheet = localStorage.getItem("docuai_sheet_view_url");
    if (savedSheet && !savedSheet.includes("1XexampleSheetUrl")) {
      setSheetViewUrl(savedSheet);
    }
  }, []);

  const handleSaveSettings = () => {
    localStorage.setItem("docuai_webhook_url", customWebhookUrl.trim());
    localStorage.setItem("docuai_sheet_view_url", sheetViewUrl.trim());
    setCustomWebhookUrl((prev) => prev.trim());
    setSheetViewUrl((prev) => prev.trim());
    setShowSettings(false);
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(APPS_SCRIPT_CODE);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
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

    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target.result;
      setFilePreview(result);
      setBase64Data(result);
      setMimeType(uploadedFile.type || "image/jpeg");
    };
    reader.readAsDataURL(uploadedFile);
  };

  // 1-Click Load Sample Invoice
  const handleLoadSample = async (sampleType = "vanguard") => {
    try {
      setExtractError(null);
      clearSyncStatus();
      setExtractedData(null);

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
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to parse document");
      }

      setExtractStep("Applying JSON schema validation...");
      await new Promise((r) => setTimeout(r, 300));

      setExtractedData(json.data);
    } catch (err) {
      setExtractError(err.message);
    } finally {
      setIsExtracting(false);
      setExtractStep("");
    }
  };

  // Call Google Sheets Sync API
  const handleSyncToSheet = async () => {
    if (!extractedData) return;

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
          customWebhookUrl: customWebhookUrl.trim() || undefined,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.error || "Failed to append to Google Sheet");
      }

      setSyncSuccess(true);
      setSyncMessage(json.message || "Row appended to Google Sheet successfully");
    } catch (err) {
      setSyncError(err.message);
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
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col gap-8">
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
          {/* Left Column: Document Upload & Preview (5 cols) */}
          <div className="lg:col-span-5 flex flex-col gap-4">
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
                      setExtractError(null);
                      clearSyncStatus();
                    }}
                    className="text-xs text-slate-400 hover:text-rose-400 transition-colors"
                  >
                    Clear
                  </button>
                )}
              </div>

              {!filePreview ? (
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                      processUploadedFile(e.dataTransfer.files[0]);
                    }
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className="border-2 border-dashed border-slate-700 hover:border-indigo-500/60 rounded-xl p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-all bg-slate-950/50 hover:bg-slate-800/30 group min-h-[320px]"
                >
                  <div className="h-12 w-12 rounded-full bg-indigo-500/10 flex items-center justify-center text-indigo-400 mb-4 group-hover:scale-110 transition-transform">
                    <UploadCloud className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-medium text-slate-200 mb-1">
                    Drag & drop invoice or receipt here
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
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        processUploadedFile(e.target.files[0]);
                      }
                    }}
                  />
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="relative rounded-xl overflow-hidden border border-slate-800 bg-slate-950 max-h-[380px] flex items-center justify-center p-2">
                    {mimeType === "application/pdf" ? (
                      <iframe
                        src={filePreview}
                        title="Uploaded PDF Invoice"
                        className="w-full h-[360px] rounded bg-white"
                      />
                    ) : (
                      <img
                        src={filePreview}
                        alt="Uploaded Invoice"
                        className="max-h-[360px] w-auto object-contain rounded shadow"
                      />
                    )}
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
                </div>
              )}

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

          {/* Right Column: Extracted Structured Data & Sync (7 cols) */}
          <div className="lg:col-span-7 flex flex-col gap-4">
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
                    onClick={handleSyncToSheet}
                    disabled={isSyncing}
                    className="w-full py-3.5 px-6 rounded-xl font-bold text-sm bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-600 hover:to-teal-600 text-white shadow-lg shadow-emerald-500/25 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {isSyncing ? (
                      <>
                        <RefreshCw className="h-4 w-4 animate-spin text-white" />
                        <span>Syncing to Google Sheet Webhook...</span>
                      </>
                    ) : (
                      <>
                        <FileSpreadsheet className="h-4 w-4" />
                        <span>🚀 Append Row to Google Sheet</span>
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
                          Open Integration Setup to configure your Webhook URL
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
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
                Serverless Webhook Sync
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

      {/* Settings & Apps Script Modal */}
      {showSettings && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-2xl w-full p-6 shadow-2xl flex flex-col gap-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Settings className="h-5 w-5 text-indigo-400" />
                <h3 className="font-bold text-base text-white">
                  Google Sheet Integration Setup
                </h3>
              </div>
              <button
                onClick={() => setShowSettings(false)}
                className="text-slate-400 hover:text-white text-sm"
              >
                ✕
              </button>
            </div>

            <div className="flex flex-col gap-4 text-xs text-slate-300">
              <div>
                <label className="block font-semibold text-slate-200 mb-1">
                  Google Sheet Webhook URL (Apps Script Web App)
                </label>
                <input
                  type="text"
                  placeholder="https://script.google.com/macros/s/.../exec"
                  value={customWebhookUrl}
                  onChange={(e) => setCustomWebhookUrl(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-slate-200 text-xs focus:ring-1 focus:ring-indigo-500 focus:outline-none font-mono"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Leave blank to use the server environment default (configured
                  in .env.local).
                </p>
              </div>

              <div>
                <label className="block font-semibold text-slate-200 mb-1">
                  Google Sheet Public View URL (Optional)
                </label>
                <input
                  type="text"
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  value={sheetViewUrl}
                  onChange={(e) => setSheetViewUrl(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2.5 text-slate-200 text-xs focus:ring-1 focus:ring-indigo-500 focus:outline-none font-mono"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  This URL will open when you click &quot;Live Google Sheet&quot; to inspect
                  newly added rows.
                </p>
              </div>

              <div className="border-t border-slate-800 pt-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-semibold text-slate-200">
                    2-Minute Google Apps Script Code:
                  </span>
                  <button
                    onClick={handleCopyCode}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs transition-colors"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copy Code</span>
                      </>
                    )}
                  </button>
                </div>

                <pre className="bg-slate-950 border border-slate-800 rounded-xl p-3 text-[11px] font-mono text-slate-300 max-h-48 overflow-y-auto">
                  {APPS_SCRIPT_CODE}
                </pre>

                <ol className="list-decimal list-inside mt-3 space-y-1 text-[11px] text-slate-400">
                  <li>Create a new Google Sheet.</li>
                  <li>
                    Click{" "}
                    <strong className="text-slate-300">
                      Extensions &gt; Apps Script
                    </strong>
                    .
                  </li>
                  <li>Paste the code above and click Save (disk icon).</li>
                  <li>
                    Click{" "}
                    <strong className="text-slate-300">
                      Deploy &gt; New deployment
                    </strong>
                    .
                  </li>
                  <li>
                    Select type: <strong className="text-slate-300">Web app</strong>.
                    Set <strong className="text-slate-300">Who has access</strong>:{" "}
                    <span className="text-emerald-400 font-semibold">Anyone</span>.
                  </li>
                  <li>Copy the Web App URL and paste it into the field above!</li>
                </ol>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
              <button
                onClick={() => setShowSettings(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveSettings}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/20 transition-all cursor-pointer"
              >
                Save Settings
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
