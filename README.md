# AI-PRPOSAL-FINAL

B2B SaaS Technical & Commercial Proposal Generator for Smart Home, HVAC, Fire Safety, IT & Software, and General Contracting teams.

## Upload-First Template Workflow
1. Open **Google Drive & CSV** (or click the banner on **New Proposal**).
2. Download the ready-made **Pricing & Category Template CSV** (`public/templates/pricing-catalog-template.csv`).
3. Fill in your companies, sectors, items, prices (USD / EGP / SAR / AED), timeframes, and VAT in Google Sheets or Excel.
4. Export as CSV and **drag & drop / upload it in Step 1** to immediately load your catalog.
5. *(Optional)* Connect a live Google Sheet or Apps Script Web App URL for two-way live sync of your catalog, sent offers totals, and offer status updates (`Pending` / `Won` / `Lost`).

## Key Updates in This Release
- **Client View / Internal View toggle**: Hides profit/service margin from printable PDFs and WhatsApp/Email exports by default.
- **Global Discount (%)** (pre-VAT) with live total updates and live margin `%` label sync.
- **Pre-export guardrails**: Warns about `[confirm qty]` placeholders and `0`-price items before PDF/WhatsApp export.
- **Direct WhatsApp (`wa.me`) & Email (`mailto:`) launchers** + awaited logging before `window.print()`.
- **Two-way Google Sheets sync**: Reads `GET ?view=totals`, upserts offers by `Ref_No`, and syncs status changes (`action: "updateStatus"`).
- **Pipeline KPI dashboard** grouped by currency (Total Quoted, Total Won, Pending Pipeline, Win Rate %).
- **Proposal revisions** (`-R1`, `-R2`), BOQ/scope row reordering, and preserved `itemCode` badges.
- **Security hardening**:
  - Neutralized CSV formula injection on browser exports.
  - Restricted logo uploads to safe raster formats (`PNG`, `JPG`, `WebP` — no SVG).
  - Removed hardcoded spreadsheet IDs from `apps-script/Code.gs`.
  - Constant-time token verification in `Code.gs`, with `POST` token sent in JSON body instead of URL query string.
  - Fixed Upstash rate-limit window expiry (`EXPIRE ... NX`).
  - Validated LLM output shapes, clamped quantities, and added fallback `reason` codes.

## Environment Variables (Vercel)
See `.env.example`:
- `OPENAI_API_KEY`: LLM API key (falls back to deterministic catalog matcher when omitted).
- `LLM_BASE_URL`: Defaults to `https://api.openai.com/v1`.
- `LLM_MODEL`: Defaults to `gpt-4o-mini`.
- `APPS_SCRIPT_TOKEN`: Shared secret matching `API_TOKEN` in Apps Script Properties (see `apps-script/SETUP.md`).
- `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN`: Optional shared rate-limit store.

## Verification
```bash
npm run check
npm test
```
