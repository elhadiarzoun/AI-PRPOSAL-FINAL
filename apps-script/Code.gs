/**
 * AI-Proposal Google Apps Script web app.
 *
 *   GET  -> returns the catalog (Catalog tab) as JSON: { items: [...] }
 *           Each item includes VAT_Percent (default 14).
 *   GET  ?view=totals -> returns the sent-offer rows (Transaction Log tab) as JSON: { items: [...] }
 *   POST -> supports:
 *           - action: "logOffer" (default) — upserts one sent offer by Ref_No in Transaction Log
 *           - action: "updateStatus"       — updates Offer_Status for an existing Ref_No
 *
 * Script Properties (Project Settings -> Script Properties):
 *   API_TOKEN         (required) — shared secret matching Vercel APPS_SCRIPT_TOKEN
 *   CATALOG_SHEET_ID  (optional) — spreadsheet ID for Catalog tab (defaults to active sheet)
 *   LOG_SHEET_ID      (optional) — spreadsheet ID for Transaction Log tab (defaults to active sheet)
 *
 * Deploy: Deploy -> New deployment -> Web app
 *         Execute as: Me    Who has access: Anyone   (the Vercel proxy calls this URL)
 */

const CATALOG_TAB = "Catalog";
const LOG_TAB = "Transaction Log";
const LOG_HEADER_ROW = 7;
const LOG_FIRST_DATA_ROW = 8;
const MAX_TEXT_LENGTH = 500;
const ALLOWED_STATUSES = ["Pending", "Won", "Lost"];

function getSpreadsheet(propName) {
  const id = PropertiesService.getScriptProperties().getProperty(propName);
  return id && id.trim()
    ? SpreadsheetApp.openById(id.trim())
    : SpreadsheetApp.getActiveSpreadsheet();
}

function timingSafeEqual(a, b) {
  const s1 = String(a || "");
  const s2 = String(b || "");
  if (s1.length !== s2.length) return false;
  let diff = 0;
  for (let i = 0; i < s1.length; i++) {
    diff |= s1.charCodeAt(i) ^ s2.charCodeAt(i);
  }
  return diff === 0;
}

function isAuthorized(e, bodyObj) {
  const expected = PropertiesService.getScriptProperties().getProperty("API_TOKEN");
  if (!expected) return false;
  const fromQuery = e && e.parameter ? e.parameter.token : "";
  const fromBody = bodyObj && typeof bodyObj === "object" ? bodyObj.token : "";
  const given = fromBody || fromQuery || "";
  return Boolean(given) && timingSafeEqual(given, expected);
}

function doGet(e) {
  if (!isAuthorized(e, null)) return jsonOut({ error: "Unauthorized" });
  if (e && e.parameter && e.parameter.view === "totals") return getTotals();
  try {
    const sheet = getSpreadsheet("CATALOG_SHEET_ID").getSheetByName(CATALOG_TAB);
    if (!sheet) return jsonOut({ error: "Catalog tab not found." });

    const values = sheet.getDataRange().getValues();
    if (!values.length) return jsonOut({ items: [] });
    const headers = values[0].map((h) => String(h).trim());
    const items = [];
    for (let r = 1; r < values.length; r++) {
      const row = values[r];
      const obj = {};
      headers.forEach((h, c) => { if (h) obj[h] = row[c]; });
      if (!obj.Item_Code || !obj.Item_Name) continue;
      if (obj.VAT_Percent === "" || obj.VAT_Percent === null || obj.VAT_Percent === undefined) {
        obj.VAT_Percent = 14;
      }
      items.push(obj);
    }
    return jsonOut({ items: items });
  } catch (err) {
    return jsonOut({ error: "Could not read the catalog: " + err.message });
  }
}

function doPost(e) {
  let payload;
  try {
    payload = JSON.parse((e && e.postData && e.postData.contents) || "{}");
  } catch {
    return jsonOut({ error: "Invalid JSON payload." });
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return jsonOut({ error: "Offer payload must be a JSON object." });
  }
  if (!isAuthorized(e, payload)) return jsonOut({ error: "Unauthorized" });

  try {
    const sheet = getSpreadsheet("LOG_SHEET_ID").getSheetByName(LOG_TAB);
    if (!sheet) return jsonOut({ error: "Transaction Log tab not found." });

    const lastCol = sheet.getLastColumn();
    const headers = sheet.getRange(LOG_HEADER_ROW, 1, 1, lastCol).getValues()[0]
      .map((h) => String(h).trim());

    if (payload.action === "updateStatus") {
      return updateOfferStatus(sheet, headers, payload.refNo, payload.offerStatus);
    }

    const values = {
      Date: payload.date,
      Time: payload.time,
      Ref_No: payload.refNo,
      Company_Name: payload.companyName,
      Client_Name: payload.clientName,
      Client_Phone: payload.clientPhone,
      Sector: payload.sector,
      Currency: payload.currency,
      Discount_Percent: payload.discountPercent,
      VAT_Amount: payload.vatAmount,
      Total_Amount: payload.totalAmount,
      Profit_Margin: payload.profitMargin,
      Duration_Days: payload.durationDays,
      Items_Count: payload.itemsCount,
      Offer_Status: payload.offerStatus,
      Sent_Via: payload.sentVia,
      Items_Summary: payload.itemsSummary,
    };

    const row = new Array(lastCol).fill("");
    headers.forEach((h, c) => {
      if (Object.prototype.hasOwnProperty.call(values, h)) {
        row[c] = safeCell(values[h]);
      }
    });

    const refCol = headers.indexOf("Ref_No");
    const lastRow = sheet.getLastRow();
    if (refCol !== -1 && payload.refNo && lastRow >= LOG_FIRST_DATA_ROW) {
      const refs = sheet.getRange(LOG_FIRST_DATA_ROW, refCol + 1, lastRow - LOG_FIRST_DATA_ROW + 1, 1).getValues();
      for (let i = 0; i < refs.length; i++) {
        if (String(refs[i][0]).trim() === String(payload.refNo).trim()) {
          const targetRow = LOG_FIRST_DATA_ROW + i;
          sheet.getRange(targetRow, 1, 1, lastCol).setValues([row]);
          return jsonOut({ ok: true, row: targetRow, updated: true });
        }
      }
    }

    const nextRow = Math.max(lastRow + 1, LOG_FIRST_DATA_ROW);
    sheet.getRange(nextRow, 1, 1, lastCol).setValues([row]);
    return jsonOut({ ok: true, row: nextRow, updated: false });
  } catch (err) {
    return jsonOut({ error: "Could not log the offer: " + err.message });
  }
}

function updateOfferStatus(sheet, headers, refNo, offerStatus) {
  const ref = String(refNo || "").trim();
  const status = String(offerStatus || "").trim();
  if (!ref || ALLOWED_STATUSES.indexOf(status) === -1) {
    return jsonOut({ error: "Invalid refNo or offerStatus." });
  }
  const refCol = headers.indexOf("Ref_No");
  const statusCol = headers.indexOf("Offer_Status");
  if (refCol === -1 || statusCol === -1) {
    return jsonOut({ error: "Ref_No or Offer_Status column not found in Transaction Log." });
  }
  const lastRow = sheet.getLastRow();
  if (lastRow < LOG_FIRST_DATA_ROW) return jsonOut({ error: "Offer not found." });
  const refs = sheet.getRange(LOG_FIRST_DATA_ROW, refCol + 1, lastRow - LOG_FIRST_DATA_ROW + 1, 1).getValues();
  for (let i = 0; i < refs.length; i++) {
    if (String(refs[i][0]).trim() === ref) {
      const targetRow = LOG_FIRST_DATA_ROW + i;
      sheet.getRange(targetRow, statusCol + 1).setValue(status);
      return jsonOut({ ok: true, row: targetRow, updated: true });
    }
  }
  return jsonOut({ error: "Offer not found." });
}

function getTotals() {
  try {
    const sheet = getSpreadsheet("LOG_SHEET_ID").getSheetByName(LOG_TAB);
    if (!sheet) return jsonOut({ error: "Transaction Log tab not found." });

    const lastRow = sheet.getLastRow();
    const lastCol = sheet.getLastColumn();
    if (lastRow < LOG_FIRST_DATA_ROW) return jsonOut({ items: [] });

    const headers = sheet.getRange(LOG_HEADER_ROW, 1, 1, lastCol).getValues()[0]
      .map((h) => String(h).trim());
    const rows = sheet.getRange(LOG_FIRST_DATA_ROW, 1, lastRow - LOG_FIRST_DATA_ROW + 1, lastCol).getValues();
    const tz = Session.getScriptTimeZone();

    const items = [];
    rows.forEach((row) => {
      const obj = {};
      headers.forEach((h, c) => {
        if (h) obj[h] = displayCell(h, row[c], tz);
      });
      if (obj.Ref_No || obj.Client_Name) items.push(obj);
    });
    return jsonOut({ items: items });
  } catch (err) {
    return jsonOut({ error: "Could not read the totals: " + err.message });
  }
}

function displayCell(header, v, tz) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, tz, header === "Time" ? "HH:mm" : "yyyy-MM-dd");
  }
  return v;
}

function safeCell(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number") return v;
  let s = String(v).slice(0, MAX_TEXT_LENGTH);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
