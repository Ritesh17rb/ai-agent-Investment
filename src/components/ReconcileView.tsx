import React, { useState } from "react";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:3001";
const MODEL = "gpt-5-nano";

function status(msg: string) {
  window.dispatchEvent(new CustomEvent("agent-status", { detail: msg }));
}

type Row = Record<string, any>;

function tryNumber(v: string) {
  const n = Number(v);
  return Number.isFinite(n) && v.trim() !== "" ? n : v;
}

function parseCSV(text: string): Row[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  if (lines.length === 0) return [];
  const headers = lines[0].split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const cols = line.split(",");
    const row: Row = {};
    headers.forEach((h, i) => (row[h] = tryNumber((cols[i] ?? "").trim())));
    return row;
  });
}

function parseInput(text: string): Row[] {
  const t = text.trim();
  if (!t) return [];
  try { const j = JSON.parse(t); return Array.isArray(j) ? j : []; } catch (_) { return parseCSV(t); }
}

const ReconcileView: React.FC = () => {
  const [abor, setAbor] = useState<Row[]>([]);
  const [ibor, setIbor] = useState<Row[]>([]);
  const [aborText, setAborText] = useState("");
  const [iborText, setIborText] = useState("");
  const [breaks, setBreaks] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  function updateCell(setter: any, r: number, k: string, v: string) {
    setter((prev: Row[]) => {
      const next = [...prev];
      const row = { ...next[r] };
      row[k] = tryNumber(v);
      next[r] = row;
      return next;
    });
  }

  async function onReconcile() {
    const parsedAbor = abor.length ? abor : parseInput(aborText);
    const parsedIbor = ibor.length ? ibor : parseInput(iborText);
    setAbor(parsedAbor);
    setIbor(parsedIbor);

    if (!Array.isArray(parsedAbor) || parsedAbor.length === 0 || !Array.isArray(parsedIbor) || parsedIbor.length === 0) {
      status("Reconcile: Please provide ABOR and IBOR datasets (JSON array or CSV) before reconciling.");
      return;
    }

    setLoading(true);
    setBreaks([]);

    const aborRows = parsedAbor.length;
    const iborRows = parsedIbor.length;
    status(`Reconcile: Model=${MODEL} | aborRows=${aborRows} | iborRows=${iborRows}`);
    status("Reconcile: Comparing ABOR vs IBOR...");

    try {
      const resp = await fetch(`${API_BASE}/api/reconcile`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: localStorage.getItem("AUTH") || "" },
        body: JSON.stringify({ aborData: parsedAbor, iborData: parsedIbor }),
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error || "Request failed");

      const breakCount = (json.breaks || []).length;
      status(`Reconcile: LLM diagnosis model=${json.diagnosis_model} | breaks=${breakCount}`);
      setBreaks(json.breaks || []);
      status("Reconcile: Diffs ready.");
    } catch (e: any) {
      status(`Reconcile: Error -> ${e.message || e}`);
    } finally {
      setLoading(false);
    }
  }

  async function onFile(e: React.ChangeEvent<HTMLInputElement>, target: "abor" | "ibor") {
    const f = e.target.files?.[0];
    if (!f) return;
    const txt = await f.text();
    if (target === "abor") setAborText(txt); else setIborText(txt);
    status(`Reconcile: Loaded ${target.toUpperCase()} file '${f.name}' (${txt.length} chars).`);
  }

  function onParse() {
    const a = parseInput(aborText);
    const b = parseInput(iborText);
    setAbor(a);
    setIbor(b);
    status("Reconcile: Parsed datasets.");
  }

  function Table({ data, onEdit }: { data: Row[]; onEdit: (r: number, k: string, v: string) => void }) {
    const headers = Object.keys(data[0] || {});
    if (headers.length === 0) return <div style={{ color: "#666" }}>No data</div>;
    return (
      <table style={{ borderCollapse: "collapse", minWidth: 400 }}>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} style={{ borderBottom: "1px solid #ccc", textAlign: "left", padding: 4 }}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, ri) => (
            <tr key={ri}>
              {headers.map((h) => (
                <td key={h} style={{ padding: 4, borderBottom: "1px solid #eee" }}>
                  <input value={String(row[h] ?? "")} onChange={(e) => onEdit(ri, h, e.target.value)} style={{ width: "100%" }} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }

  return (
    <div>
      <h3>Ops Reconciliation</h3>

      <div style={{ display: "flex", gap: 16, marginBottom: 12 }}>
        <div style={{ flex: 1 }}>
          <h4>ABOR Input (JSON array or CSV)</h4>
          <textarea value={aborText} onChange={(e) => setAborText(e.target.value)} rows={8} style={{ width: "100%" }} />
          <input type="file" accept=".json,.csv,.txt" onChange={(e) => onFile(e, "abor")} />
        </div>
        <div style={{ flex: 1 }}>
          <h4>IBOR Input (JSON array or CSV)</h4>
          <textarea value={iborText} onChange={(e) => setIborText(e.target.value)} rows={8} style={{ width: "100%" }} />
          <input type="file" accept=".json,.csv,.txt" onChange={(e) => onFile(e, "ibor")} />
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <button onClick={onParse}>Parse Inputs</button>
        <button onClick={() => { setAbor([]); setIbor([]); setBreaks([]); }}>Clear Parsed Tables</button>
        <button onClick={onReconcile} disabled={loading}>Reconcile</button>
      </div>

      <div style={{ display: "flex", gap: 16 }}>
        <div>
          <h4>ABOR</h4>
          {abor.length ? (<Table data={abor} onEdit={(r, k, v) => updateCell(setAbor, r, k, v)} />) : (<div style={{ color: "#666" }}>No ABOR data parsed yet.</div>)}
        </div>
        <div>
          <h4>IBOR</h4>
          {ibor.length ? (<Table data={ibor} onEdit={(r, k, v) => updateCell(setIbor, r, k, v)} />) : (<div style={{ color: "#666" }}>No IBOR data parsed yet.</div>)}
        </div>
      </div>

      {breaks.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <h4>Breaks</h4>
          <table style={{ borderCollapse: "collapse", width: "100%" }}>
            <thead>
              <tr>
                <th style={{ borderBottom: "1px solid #ccc", textAlign: "left", padding: 4 }}>Key</th>
                <th style={{ borderBottom: "1px solid #ccc", textAlign: "left", padding: 4 }}>Type</th>
                <th style={{ borderBottom: "1px solid #ccc", textAlign: "left", padding: 4 }}>Diff Amount</th>
                <th style={{ borderBottom: "1px solid #ccc", textAlign: "left", padding: 4 }}>Fields</th>
                <th style={{ borderBottom: "1px solid #ccc", textAlign: "left", padding: 4 }}>AI Diagnosis</th>
              </tr>
            </thead>
            <tbody>
              {breaks.map((br, i) => (
                <tr key={i}>
                  <td style={{ padding: 4, borderBottom: "1px solid #eee" }}>{br.key}</td>
                  <td style={{ padding: 4, borderBottom: "1px solid #eee" }}>{br.type}</td>
                  <td style={{ padding: 4, borderBottom: "1px solid #eee" }}>{br.diffAmount}</td>
                  <td style={{ padding: 4, borderBottom: "1px solid #eee" }}>
                    {br.fields?.map((f: any, j: number) => (
                      <div key={j}>
                        <span style={{ color: "red" }}>{f.field}</span>: {f.abor} vs {f.ibor} (diff {f.diff})
                      </div>
                    ))}
                  </td>
                  <td style={{ padding: 4, borderBottom: "1px solid #eee" }}>
                    {br.ai?.diagnosis ? (
                      <div>
                        <div><b>{br.ai.diagnosis}</b> ({Math.round((br.ai.confidence || 0) * 100)}%)</div>
                        <div>{br.ai.explanation}</div>
                      </div>
                    ) : (
                      <div>{br.ai?.error || "No AI response"}</div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export default ReconcileView;
