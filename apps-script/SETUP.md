# Apps Script Setup (Optional Live Google Sheets Sync)

You can use AI-Proposal immediately by downloading the **Pricing & Category Template CSV**, filling it in, and uploading it in the **Google Drive & CSV** modal.

If you also want two-way live sync with Google Sheets (read catalog + read/write sent offers + sync offer status updates), follow the steps below.

## 1. Create your sheet from the template
1. Open the app → **Google Drive & CSV**.
2. Click **Download Pricing Template (CSV)** (or use `public/templates/pricing-catalog-template.csv`).
3. Import it into a Google Sheet tab named **`Catalog`**.
4. Create a second tab named **`Transaction Log`** with headers on **row 7** (data starts on **row 8**):
   `Date, Time, Ref_No, Company_Name, Client_Name, Client_Phone, Sector, Currency, Discount_Percent, VAT_Amount, Total_Amount, Profit_Margin, Duration_Days, Items_Count, Offer_Status, Sent_Via, Items_Summary`

## 2. Add the script
1. In the Google Sheet, click **Extensions → Apps Script**.
2. Replace the default code with the contents of `apps-script/Code.gs`, then save.

## 3. Configure Script Properties
1. Generate a random secret token (for example, `openssl rand -hex 32`).
2. In Apps Script: **Project Settings (gear icon) → Script Properties → Add script property**.
   - `API_TOKEN` (**required**): paste the secret token.
   - `CATALOG_SHEET_ID` (optional): only needed if the Catalog tab lives in a different spreadsheet.
   - `LOG_SHEET_ID` (optional): only needed if the Transaction Log tab lives in a different spreadsheet.
3. In Vercel: **Settings → Environment Variables** → add `APPS_SCRIPT_TOKEN` with the **exact same token**, then redeploy.

## 4. Deploy
1. Click **Deploy → New deployment → Web app**.
2. **Execute as:** Me.
3. **Who has access:** Anyone (required so the Vercel proxy can call it without interactive Google sign-in; requests are gated by `API_TOKEN`).
4. Copy the Web app URL (`https://script.google.com/macros/s/.../exec`) and paste it into the optional live-sync fields in the app.

## Security Notes
- No spreadsheet IDs are hardcoded in `Code.gs`.
- `POST` requests send `token` inside the JSON body rather than the URL query string.
- `Code.gs` compares tokens in constant time and neutralizes spreadsheet formula injection on writes.
- After editing `Code.gs`, use **Deploy → Manage deployments → Edit → New version → Deploy** so the URL stays the same.
