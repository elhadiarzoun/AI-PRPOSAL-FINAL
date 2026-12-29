const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const { getAppsScriptToken, withAppsScriptToken } = require("../lib/apps-script-token");
const { clientIp } = require("../lib/rate-limit");
const generateProposal = require("../api/generate-proposal");
const logOffer = require("../api/log-offer");
const fetchCatalog = require("../api/fetch-catalog");

function makeRes() {
  const res = {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
  return res;
}

test("apps-script-token helpers", () => {
  const prev = process.env.APPS_SCRIPT_TOKEN;
  process.env.APPS_SCRIPT_TOKEN = " secret-123 ";
  assert.equal(getAppsScriptToken(), "secret-123");
  assert.equal(
    withAppsScriptToken("https://script.google.com/macros/s/abc/exec"),
    "https://script.google.com/macros/s/abc/exec?token=secret-123"
  );
  assert.equal(
    withAppsScriptToken("https://docs.google.com/spreadsheets/d/xyz/edit"),
    "https://docs.google.com/spreadsheets/d/xyz/edit"
  );
  if (prev === undefined) delete process.env.APPS_SCRIPT_TOKEN;
  else process.env.APPS_SCRIPT_TOKEN = prev;
});

test("rate-limit clientIp prefers x-real-ip", () => {
  assert.equal(
    clientIp({ headers: { "x-real-ip": "1.2.3.4", "x-forwarded-for": "5.6.7.8, 9.9.9.9" } }),
    "1.2.3.4"
  );
  assert.equal(
    clientIp({ headers: { "x-forwarded-for": "5.6.7.8, 9.9.9.9" } }),
    "5.6.7.8"
  );
});

test("generate-proposal validates inputs and returns reason on fallback", async () => {
  const prevKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;

  const r1 = makeRes();
  await generateProposal({ method: "POST", body: { rawInquiry: "" } }, r1);
  assert.equal(r1.statusCode, 400);

  const r2 = makeRes();
  await generateProposal({ method: "POST", body: { rawInquiry: "need AC", currency: "EUR" } }, r2);
  assert.equal(r2.statusCode, 400);

  const r3 = makeRes();
  await generateProposal({ method: "POST", body: { rawInquiry: "need AC", currency: "EGP", catalogItems: [] } }, r3);
  assert.equal(r3.statusCode, 200);
  assert.equal(r3.body.fallback, true);
  assert.equal(r3.body.reason, "no-api-key");

  if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = prevKey;
});

test("generate-proposal coerces malformed LLM arrays and preserves itemCode", async () => {
  const prevKey = process.env.OPENAI_API_KEY;
  const prevFetch = global.fetch;
  process.env.OPENAI_API_KEY = "test-key";
  global.fetch = async () => ({
    ok: true,
    json: async () => ({
      choices: [{
        message: {
          content: JSON.stringify({
            executiveSummary: "Summary text",
            scopeOfWork: "- Supply\n- Install",
            termsAndConditions: "1. Net 30",
            timelineSummary: "5 days",
            lineItems: [{ itemCode: "SH-001", item: "Sensor", qty: 5, unit: "pcs", unitPrice: 999999 }],
          }),
        },
      }],
    }),
  });

  const res = makeRes();
  await generateProposal({
    method: "POST",
    body: {
      rawInquiry: "5 motion sensors",
      sector: "Smart Home & Lighting",
      currency: "EGP",
      catalogItems: [{
        Item_Code: "SH-001",
        Company_Name: "ATC Group",
        Sector: "Smart Home & Lighting",
        Item_Name: "PIR Sensor",
        Unit: "pcs",
        Unit_Price_EGP: 2250,
        Timeframe_Days: 2,
      }],
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.source, "llm");
  assert.deepEqual(res.body.proposal.scopeOfWork, ["Supply", "Install"]);
  assert.deepEqual(res.body.proposal.termsAndConditions, ["Net 30"]);
  assert.equal(res.body.proposal.lineItems[0].itemCode, "SH-001");
  assert.equal(res.body.proposal.lineItems[0].unitPrice, 2250);

  global.fetch = prevFetch;
  if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = prevKey;
});

test("log-offer sends token in JSON body and supports updateStatus", async () => {
  const prevTok = process.env.APPS_SCRIPT_TOKEN;
  const prevFetch = global.fetch;
  process.env.APPS_SCRIPT_TOKEN = "tok-xyz";
  let capturedUrl = "";
  let capturedBody = null;
  global.fetch = async (url, opts) => {
    capturedUrl = String(url);
    capturedBody = JSON.parse(opts.body);
    return {
      ok: true,
      url: String(url),
      status: 200,
      text: async () => JSON.stringify({ ok: true }),
    };
  };

  const res = makeRes();
  await logOffer({
    method: "POST",
    body: {
      webhookUrl: "https://script.google.com/macros/s/abc/exec",
      action: "updateStatus",
      refNo: "PROP-2026-100001",
      offerStatus: "Won",
    },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(capturedUrl.includes("token="), false);
  assert.equal(capturedBody.token, "tok-xyz");
  assert.equal(capturedBody.action, "updateStatus");
  assert.equal(capturedBody.offerStatus, "Won");

  const badRes = makeRes();
  await logOffer({
    method: "POST",
    body: { webhookUrl: "https://evil.example.com/hook", action: "logOffer", offer: {} },
  }, badRes);
  assert.equal(badRes.statusCode, 400);

  global.fetch = prevFetch;
  if (prevTok === undefined) delete process.env.APPS_SCRIPT_TOKEN;
  else process.env.APPS_SCRIPT_TOKEN = prevTok;
});

test("fetch-catalog appends view=totals and blocks non-Google hosts", async () => {
  const prevTok = process.env.APPS_SCRIPT_TOKEN;
  const prevFetch = global.fetch;
  process.env.APPS_SCRIPT_TOKEN = "tok-abc";
  let capturedUrl = "";
  global.fetch = async (url) => {
    capturedUrl = String(url);
    return {
      ok: true,
      url: String(url),
      status: 200,
      text: async () => JSON.stringify({ items: [{ Ref_No: "PROP-1" }] }),
    };
  };

  const res = makeRes();
  await fetchCatalog({
    method: "POST",
    body: { url: "https://script.google.com/macros/s/abc/exec", view: "totals" },
  }, res);

  assert.equal(res.statusCode, 200);
  assert.ok(capturedUrl.includes("view=totals"));
  assert.ok(capturedUrl.includes("token=tok-abc"));
  assert.equal(res.body.items.length, 1);

  const badRes = makeRes();
  await fetchCatalog({
    method: "POST",
    body: { url: "https://example.com/sheet.csv" },
  }, badRes);
  assert.equal(badRes.statusCode, 400);

  global.fetch = prevFetch;
  if (prevTok === undefined) delete process.env.APPS_SCRIPT_TOKEN;
  else process.env.APPS_SCRIPT_TOKEN = prevTok;
});

test("public/index.html renders lang, new, editor, saved screens and modal without ReferenceError", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "public", "index.html"), "utf8");
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length >= 2);
  const appScript = scripts[scripts.length - 1][1];

  const store = new Map();
  const elements = new Map();
  const makeEl = () => ({
    innerHTML: "",
    textContent: "",
    value: "",
    disabled: false,
    className: "",
    src: "",
    onload: null,
    onerror: null,
    classList: {
      add() {},
      remove() {},
      toggle() {},
    },
    appendChild() {},
    remove() {},
  });

  const sandbox = {
    console,
    Date,
    Math,
    Intl,
    JSON,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Set,
    Map,
    RegExp,
    Error,
    Uint32Array,
    URL,
    Blob: class {},
    FileReader: class {},
    setTimeout: () => 0,
    clearTimeout: () => {},
    encodeURIComponent,
    decodeURIComponent,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    },
    window: {
      location: { protocol: "https:", href: "" },
      crypto: { getRandomValues: (arr) => { arr[0] = 123456; return arr; } },
      open: () => {},
      print: () => {},
    },
    navigator: { clipboard: { writeText: async () => {} } },
    document: {
      documentElement: { lang: "en", dir: "ltr" },
      body: { appendChild() {}, removeChild() {} },
      createElement: () => makeEl(),
      getElementById: (id) => {
        if (!elements.has(id)) elements.set(id, makeEl());
        return elements.get(id);
      },
    },
  };

  vm.runInNewContext(appScript, sandbox, { filename: "public/index.html" });
  const appState = vm.runInNewContext("state", sandbox);

  // Verify every screen renders cleanly without throwing.
  for (const lang of ["en", "ar"]) {
    sandbox.chooseInitialLanguage(lang);
    assert.ok(sandbox.document.getElementById("app-root").innerHTML.includes("generateProposal"));

    appState.activeProposal = {
      id: "prop-test",
      refNumber: "PROP-2026-123456",
      companyName: "ATC Group",
      clientName: "Test Client",
      clientPhone: "+201001234567",
      sector: "Smart Home & Lighting",
      currency: "EGP",
      language: lang,
      vatPercent: 14,
      discountPercent: 10,
      profitMargin: 20,
      offerStatus: "Pending",
      createdAt: "2026-12-29",
      executiveSummary: "Summary",
      scopeOfWork: ["Install"],
      lineItems: [{ id: "r-1", itemCode: "SH-001", item: "Sensor", qty: 2, unit: "pcs", unitPrice: 1000, timeframeDays: 2 }],
      timelineSummary: "2 days",
      termsAndConditions: ["Net 30"],
      source: "fallback",
    };
    appState.showMarginToClient = false;
    sandbox.navigate("editor");
    assert.ok(sandbox.document.getElementById("app-root").innerHTML.includes("PROP-2026-123456"));
    assert.ok(!sandbox.document.getElementById("app-root").innerHTML.includes("margin-amount-cell"));

    appState.showMarginToClient = true;
    sandbox.render();
    assert.ok(sandbox.document.getElementById("app-root").innerHTML.includes("margin-amount-cell"));
    sandbox.recalculateTotalsUI();

    appState.sentTotals = [
      { date: "2026-12-29", time: "10:00", refNo: "PROP-2026-123456", clientName: "Test", currency: "EGP", totalAmount: 2500, offerStatus: "Won", sentVia: "WhatsApp/Email" },
    ];
    appState.savedProposals = [appState.activeProposal];
    appState.totalsWebhookUrl = "https://script.google.com/macros/s/abc/exec";
    sandbox.navigate("saved");
    assert.ok(sandbox.document.getElementById("app-root").innerHTML.includes("syncTotalsFromGoogleSheet"));
    assert.ok(sandbox.document.getElementById("app-root").innerHTML.includes("reviseSavedProposal"));

    sandbox.openCatalogModal();
  }
});
