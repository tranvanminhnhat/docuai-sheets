import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
} from "node:crypto";

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const INVOICE_HEADERS = [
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
  "Items Breakdown",
];

function getEncryptionKey() {
  const encoded = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY;
  if (!encoded) throw new Error("GOOGLE_TOKEN_ENCRYPTION_KEY is not configured.");

  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) {
    throw new Error("GOOGLE_TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  }
  return key;
}

export function encryptGoogleRefreshToken(token) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ciphertext].map((part) => part.toString("base64url")).join(".");
}

export function decryptGoogleRefreshToken(encryptedToken) {
  const [encodedIv, encodedTag, encodedCiphertext] = encryptedToken.split(".");
  if (!encodedIv || !encodedTag || !encodedCiphertext) {
    throw new Error("Stored Google credentials are invalid. Reconnect Google Sheets.");
  }

  const decipher = createDecipheriv(
    "aes-256-gcm",
    getEncryptionKey(),
    Buffer.from(encodedIv, "base64url")
  );
  decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encodedCiphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function getGoogleOAuthConfig() {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    throw new Error("Google OAuth is not configured on this server.");
  }
  return { clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET };
}

export function getGoogleRedirectUri(requestUrl) {
  const configuredUri = process.env.GOOGLE_REDIRECT_URI;
  if (configuredUri) return configuredUri;
  return new URL("/api/google/callback", requestUrl).toString();
}

export function buildGoogleAuthorizationUrl({ requestUrl, state }) {
  const { clientId } = getGoogleOAuthConfig();
  const authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorizationUrl.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getGoogleRedirectUri(requestUrl),
    response_type: "code",
    scope: "openid email https://www.googleapis.com/auth/drive.file",
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  }).toString();
  return authorizationUrl;
}

async function exchangeAuthorizationCode({ code, requestUrl }) {
  const { clientId, clientSecret } = getGoogleOAuthConfig();
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: getGoogleRedirectUri(requestUrl),
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error_description || result.error || "Google authorization failed.");
  }
  return result;
}

export async function exchangeGoogleCode({ code, requestUrl }) {
  return exchangeAuthorizationCode({ code, requestUrl });
}

export async function refreshGoogleAccessToken(refreshToken) {
  const { clientId, clientSecret } = getGoogleOAuthConfig();
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json();
  if (!response.ok || !result.access_token) {
    throw new Error(result.error === "invalid_grant"
      ? "Google authorization expired or was revoked. Reconnect Google Sheets in Integration Setup."
      : "Could not refresh Google authorization. Reconnect Google Sheets and try again.");
  }
  return result.access_token;
}

async function googleApiRequest(url, accessToken, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
    signal: AbortSignal.timeout(20000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    console.error("Google Sheets API error:", response.status, payload?.error?.message);
    throw new Error("Google Sheets could not complete the request. Reconnect Google Sheets if access was revoked.");
  }
  return payload;
}

export async function createInvoiceSpreadsheet(accessToken) {
  const spreadsheet = await googleApiRequest(GOOGLE_SHEETS_API, accessToken, {
    method: "POST",
    body: JSON.stringify({
      properties: { title: "DocuAI Invoice Records" },
      sheets: [{ properties: { title: "Invoices", gridProperties: { frozenRowCount: 1 } } }],
    }),
  });

  await googleApiRequest(
    `${GOOGLE_SHEETS_API}/${spreadsheet.spreadsheetId}/values/Invoices%21A1%3AK1?valueInputOption=RAW`,
    accessToken,
    {
      method: "PUT",
      body: JSON.stringify({ values: [INVOICE_HEADERS] }),
    }
  );

  return {
    id: spreadsheet.spreadsheetId,
    url: spreadsheet.spreadsheetUrl,
  };
}

function cleanSheetField(value, fallback = "N/A") {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  const normalized = trimmed.toLowerCase();
  if (
    normalized === "null" ||
    normalized === "undefined" ||
    normalized === "none" ||
    normalized === "n/a"
  ) {
    return fallback;
  }
  return trimmed;
}

export async function appendInvoiceRow({ accessToken, spreadsheetId, data }) {
  const itemsSummary = Array.isArray(data.items)
    ? data.items.map((item) => `${item.description || ""} (x${item.quantity || 1} = ${item.total || 0})`).join("; ")
    : "";
  const row = [
    new Date().toISOString(),
    cleanSheetField(data.vendorName),
    cleanSheetField(data.invoiceNumber),
    cleanSheetField(data.invoiceDate),
    Number(data.totalAmount) || 0,
    cleanSheetField(data.currency, "USD"),
    Number(data.tax) || 0,
    Number(data.subtotal) || 0,
    cleanSheetField(data.paymentMethod),
    Array.isArray(data.items) ? data.items.length : 0,
    itemsSummary,
  ];

  await googleApiRequest(
    `${GOOGLE_SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/Invoices%21A%3AK:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({ values: [row] }),
    }
  );
}

export async function appendInvoiceRows({ accessToken, spreadsheetId, invoices }) {
  const rows = invoices.map(({ data }) => {
    const itemsSummary = Array.isArray(data.items)
      ? data.items.map((item) => `${item.description || ""} (x${item.quantity || 1} = ${item.total || 0})`).join("; ")
      : "";

    return [
      new Date().toISOString(),
      cleanSheetField(data.vendorName),
      cleanSheetField(data.invoiceNumber),
      cleanSheetField(data.invoiceDate),
      Number(data.totalAmount) || 0,
      cleanSheetField(data.currency, "USD"),
      Number(data.tax) || 0,
      Number(data.subtotal) || 0,
      cleanSheetField(data.paymentMethod),
      Array.isArray(data.items) ? data.items.length : 0,
      itemsSummary,
    ];
  });

  if (rows.length === 0) {
    throw new Error("No invoice rows were provided for export.");
  }

  await googleApiRequest(
    `${GOOGLE_SHEETS_API}/${encodeURIComponent(spreadsheetId)}/values/Invoices%21A%3AK:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({ values: rows }),
    }
  );
}