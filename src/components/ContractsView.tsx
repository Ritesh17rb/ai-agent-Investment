import React, { useState } from "react";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:3001";
const MODEL = "gpt-5-nano";

function status(msg: string) {
  window.dispatchEvent(new CustomEvent("agent-status", { detail: msg }));
}

function formatUSD(n: number) {
  try { return `$${n.toLocaleString()}`; } catch { return String(n); }
}

function displayText(v: any): string {
  if (v == null) return "";
  if (typeof v === "string") return v;
  try { return JSON.stringify(v, null, 2); } catch { return String(v); }
}

const ContractsView: React.FC = () => {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"expense" | "revenue">("expense");
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] || null;
    setFile(f);
    if (!f) return;
    status(`Contracts: Loaded file '${f.name}' (${f.size} bytes).`);
  }

  async function onAnalyze() {
    if (!file) {
      status("Contracts: Please upload a PDF, DOCX, or TXT file first.");
      return;
    }
    setLoading(true);
    setResult(null);

    status(`Contracts: Model=${MODEL} | mode=${mode} | file='${file.name}'`);
    status("Contracts: Extracting text and inferring portfolio value from the document...");

    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("mode", mode);

      const resp = await fetch(`${API_BASE}/api/analyze`, {
        method: "POST",
        headers: { Authorization: localStorage.getItem("AUTH") || "" },
        body: fd,
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || "Request failed");

      const pv = json.portfolio_value;
      const impact = json.estimated_annual_impact;
      status(`Contracts: Inferred portfolio value=${pv != null ? formatUSD(Number(pv)) : "n/a"}`);
      status(`Contracts: LLM returned impact=${impact != null ? formatUSD(Number(impact)) : "n/a"}`);
      setResult(json);
      status("Contracts: Analysis complete.");
    } catch (e: any) {
      status(`Contracts: Error -> ${e.message || e}`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <h3>Contract Intelligence</h3>
      <div style={{ display: "flex", gap: 8 }}>
        <div>
          <label>
            Upload file (.pdf, .docx, .txt):
            <input type="file" accept=".pdf,.docx,.txt" onChange={onFile} style={{ display: "block", marginTop: 4 }} />
          </label>
          <div style={{ marginTop: 8 }}>
            <label>
              Mode:
              <select value={mode} onChange={(e) => setMode(e.target.value as any)}>
                <option value="expense">Expense</option>
                <option value="revenue">Revenue</option>
              </select>
            </label>
          </div>
          <div style={{ marginTop: 8 }}>
            <button onClick={onAnalyze} disabled={loading || !file}>Analyze</button>
          </div>
        </div>
      </div>

      {result && (
        <div style={{ marginTop: 16, border: "1px solid #ddd", padding: 12 }}>
          <h4>Financial Summary</h4>
          <div>Mode: {result.mode}</div>
          <div>Portfolio Value: {result.portfolio_value != null ? `$${Number(result.portfolio_value).toLocaleString()}` : "n/a"}</div>
          <div>Estimated Annual Impact: {result.estimated_annual_impact != null ? `$${Number(result.estimated_annual_impact).toLocaleString()}` : "n/a"}</div>
          <div style={{ marginTop: 8 }}>
            <div><b>Fee Clause</b></div>
            <pre style={{ whiteSpace: "pre-wrap" }}>{displayText(result.fee_clause)}</pre>
          </div>
          <div style={{ marginTop: 8 }}>
            <div><b>Formula</b></div>
            <pre style={{ whiteSpace: "pre-wrap" }}>{displayText(result.formula)}</pre>
          </div>
          {Array.isArray(result.assumptions) && result.assumptions.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <div><b>Assumptions</b></div>
              <ul>
                {result.assumptions.map((a: any, i: number) => (
                  <li key={i}>{typeof a === "string" ? a : displayText(a)}</li>
                ))}
              </ul>
            </div>
          )}
          {result.reasoning && (
            <div style={{ marginTop: 8 }}>
              <div><b>Reasoning</b></div>
              <pre style={{ whiteSpace: "pre-wrap" }}>{displayText(result.reasoning)}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ContractsView;
