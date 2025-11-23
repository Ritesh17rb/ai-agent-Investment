import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import https from "https";
import fetch from "node-fetch";
import multer from "multer";
import { PDFParse } from "pdf-parse";
import mammoth from "mammoth";

// Load env vars
dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

// CORS: allow local dev frontend
app.use(
  cors({ origin: (origin, cb) => cb(null, true), credentials: true })
);
app.use(express.json({ limit: "10mb" }));

// Multer for file uploads (memory storage)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// Always use an agent that disables TLS verification for internal SSL quirks
const httpsAgent = new https.Agent({ rejectUnauthorized: false });

function getApiKey(req) {
  const hdr = req.headers["authorization"] || req.headers["Authorization"];
  if (hdr && hdr.trim()) return hdr.replace(/\s+/g, " ");
  const token = process.env.LLM_FOUNDRY_TOKEN || process.env.OPENAI_API_KEY;
  if (!token) return null;
  if (/^Bearer\s+/i.test(token)) return token;
  return `Bearer ${token}`;
}

async function callLLM(messages, apiKey, options = {}) {
  const body = { model: "gpt-5-nano", messages, temperature: options.temperature ?? 1 };
  const resp = await fetch("https://llmfoundry.straive.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: apiKey },
    body: JSON.stringify(body),
    agent: httpsAgent,
  });
  if (!resp.ok) { const text = await resp.text().catch(() => ""); throw new Error(`LLM request failed ${resp.status}: ${text}`); }
  const json = await resp.json();
  return json?.choices?.[0]?.message?.content ?? "";
}

function safeJsonParse(text) {
  try { return JSON.parse(text); } catch (_) {
    const m = text.match(/\{[\s\S]*\}/); if (m) { try { return JSON.parse(m[0]); } catch (_) {} }
    return { raw: text };
  }
}

async function extractTextFromPDFBuffer(buf) {
  const parser = new PDFParse({ data: buf });
  const textResult = await parser.getText();
  await parser.destroy();
  // pdf-parse getText returns { text, pages, total }; use .text
  return textResult?.text || "";
}

async function extractTextFromFile(file) {
  const name = (file.originalname || "").toLowerCase();
  if (name.endsWith(".pdf")) {
    return await extractTextFromPDFBuffer(file.buffer);
  }
  if (name.endsWith(".docx")) {
    const res = await mammoth.extractRawText({ buffer: file.buffer });
    return res.value || "";
  }
  return file.buffer.toString("utf8");
}

// Endpoint A: Contract Intelligence via file upload
app.post("/api/analyze", upload.single("file"), async (req, res) => {
  try {
    const apiKey = getApiKey(req);
    if (!apiKey) return res.status(401).json({ error: "Missing API key" });

    const mode = String((req.body?.mode || "expense")).toLowerCase();
    const file = req.file;
    if (!file) return res.status(400).json({ error: "Missing uploaded file under field 'file'" });

    const text = await extractTextFromFile(file);
    if (!text.trim()) return res.status(400).json({ error: "Uploaded file contains no extractable text" });

    const messages = [
      { role: "system", content: "You are a Contract Intelligence Analyst. Extract fee clauses and formulas from provided asset management contract text. Respond ONLY with strict JSON. Keys: mode, fee_clause, formula, portfolio_value, estimated_annual_impact, assumptions, reasoning. Extract or infer portfolio_value from the document; if unavailable, set portfolio_value to null and explain. Mode is either 'expense' or 'revenue'. Compute estimated_annual_impact as a number in dollars using the extracted/inferred portfolio_value. Keep reasoning concise." },
      { role: "user", content: `Mode: ${mode}\n\nContract Text:\n${text}` },
    ];

    const llmContent = await callLLM(messages, apiKey);
    const parsed = safeJsonParse(llmContent);

    const pv = Number(parsed.portfolio_value);
    const result = {
      mode: parsed.mode || mode,
      fee_clause: parsed.fee_clause || "",
      formula: parsed.formula || "",
      portfolio_value: Number.isFinite(pv) ? pv : null,
      estimated_annual_impact: Number(parsed.estimated_annual_impact) || null,
      assumptions: Array.isArray(parsed.assumptions) ? parsed.assumptions : [],
      reasoning: parsed.reasoning || (parsed.raw ? parsed.raw : ""),
      raw_response: parsed.raw ? parsed.raw : undefined,
    };

    return res.json(result);
  } catch (err) {
    console.error("/api/analyze error", err);
    return res.status(500).json({ error: String(err.message || err) });
  }
});

// Endpoint B: Ops Reconciliation (accepts JSON arrays only)
app.post("/api/reconcile", async (req, res) => {
  try {
    const apiKey = getApiKey(req);
    if (!apiKey) return res.status(401).json({ error: "Missing API key" });

    const { aborData, iborData } = req.body || {};
    if (!Array.isArray(aborData) || !Array.isArray(iborData)) {
      return res.status(400).json({ error: "Body must include arrays 'aborData' and 'iborData'" });
    }

    function chooseKeyFields(sample) {
      if (!sample || typeof sample !== "object") return null;
      const keys = Object.keys(sample);
      const primary = ["id", "security", "symbol", "cusip", "isin", "tradeId", "positionId", "account"];
      for (const k of primary) if (keys.includes(k)) return [k];
      const composite = [["account", "security", "date"], ["portfolio", "security", "date"], ["account", "symbol", "date"]];
      for (const set of composite) if (set.every((k) => keys.includes(k))) return set;
      return null;
    }

    function makeKey(row, keyFields, index) { return keyFields ? keyFields.map((k) => String(row[k])).join("|") : `idx:${index}`; }
    function numericFieldsOf(obj) { return Object.entries(obj).filter(([_, v]) => typeof v === "number").map(([k]) => k); }

    const keyFields = chooseKeyFields(aborData[0] || iborData[0] || {});
    const iborIndex = new Map();
    iborData.forEach((row, i) => iborIndex.set(makeKey(row, keyFields, i), { row, i }));

    const breaks = [];

    const EPS = 1e-9;
    aborData.forEach((aRow, ai) => {
      const key = makeKey(aRow, keyFields, ai);
      const match = iborIndex.get(key);
      if (!match) {
        breaks.push({ key, type: "missing_in_ibor", fields: [], diffAmount: null, aborRow: aRow, iborRow: null });
        return;
      }
      const bRow = match.row;
      const aNums = numericFieldsOf(aRow);
      const bNums = numericFieldsOf(bRow);
      const commonNumeric = aNums.filter((k) => bNums.includes(k));

      const fieldDiffs = [];
      let diffAmount = 0;
      commonNumeric.forEach((k) => {
        const aVal = aRow[k]; const bVal = bRow[k]; const diff = Number(aVal) - Number(bVal);
        if (Math.abs(diff) > EPS) { fieldDiffs.push({ field: k, abor: aVal, ibor: bVal, diff }); }
        if (k.toLowerCase().includes("amount") || k.toLowerCase() === "nav") { diffAmount = Math.abs(diff); }
      });
      if (!diffAmount && fieldDiffs.length) { diffAmount = fieldDiffs.reduce((s, d) => s + Math.abs(d.diff), 0); }
      if (fieldDiffs.length) { breaks.push({ key, type: "mismatch", fields: fieldDiffs, diffAmount, aborRow: aRow, iborRow: bRow }); }
    });

    iborData.forEach((bRow, bi) => {
      const key = makeKey(bRow, keyFields, bi);
      const present = aborData.some((aRow, ai) => makeKey(aRow, keyFields, ai) === key);
      if (!present) { breaks.push({ key, type: "missing_in_abor", fields: [], diffAmount: null, aborRow: null, iborRow: bRow }); }
    });

    if (breaks.length === 0) { return res.json({ breaks: [], diagnosis_model: "gpt-5-nano" }); }

    const diagnosed = [];
    for (const br of breaks) {
      const messages = [
        { role: "system", content: "You are an Ops Reconciliation Analyst. Diagnose ABOR vs IBOR breaks. Return ONLY JSON with keys: diagnosis, classification, recommendation, confidence (0-1), explanation. classification must be one of: market_price_difference, missing_trade, corporate_action, fx_mismatch, system_mapping_error, accrual_timing, wire_fee, withheld_tax, stale_price, missing_booking. recommendation must be a concrete next action (e.g., Book the trade in ABOR with trade date YYYY-MM-DD, Update FX rate to match benchmark). Keep explanation to <=2 sentences." },
        { role: "user", content: `Break Type: ${br.type}\nKey: ${br.key}\nDiff Amount: ${br.diffAmount}\nField Diffs: ${JSON.stringify(br.fields)}\nABOR Row: ${JSON.stringify(br.aborRow)}\nIBOR Row: ${JSON.stringify(br.iborRow)}` },
      ];
      try {
        const llmContent = await callLLM(messages, apiKey, { temperature: 1 });
        const parsed = safeJsonParse(llmContent);
        diagnosed.push({ ...br, ai: parsed });
      } catch (e) {
        diagnosed.push({ ...br, ai: { error: String(e.message || e) } });
      }
    }

        // Compute totals
    const totals = {
      breaks: diagnosed.length,
      missing_in_ibor: diagnosed.filter((b) => b.type === "missing_in_ibor").length,
      missing_in_abor: diagnosed.filter((b) => b.type === "missing_in_abor").length,
      mismatches: diagnosed.filter((b) => b.type === "mismatch").length,
    };

    // Supervisor summary: global decisions and next steps
    let supervisor = {};
    try {
      const supMsgs = [
        { role: "system", content: "You are an Ops Reconciliation Supervisor. Given a list of diagnosed ABOR vs IBOR breaks, produce a concise operational summary and decisions. Return ONLY JSON with keys: summary_text, by_classification (object mapping classification->count), recommended_next_steps (array of strings), status_decisions (array of {key, status, note}). status must be one of: Open, Investigating, Resolved, Ignored. Keep summary_text <= 3 sentences." },
        { role: "user", content: "Diagnosed Breaks:\n" + JSON.stringify(diagnosed)},
      ];
      const supContent = await callLLM(supMsgs, apiKey, { temperature: 1 });
      supervisor = safeJsonParse(supContent);
    } catch (e) {
      supervisor = { error: String(e.message || e) };
    }

    return res.json({ breaks: diagnosed, diagnosis_model: "gpt-5-nano", totals, supervisor });
  } catch (err) {
    console.error("/api/reconcile error", err);
    return res.status(500).json({ error: String(err.message || err) });
  }
});

app.get("/api/health", (req, res) => { res.json({ ok: true }); });

app.listen(PORT, () => { console.log(`Backend listening on http://localhost:${PORT}`); });



