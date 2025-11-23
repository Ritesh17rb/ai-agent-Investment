import React, { useEffect, useState } from "react";
import AgentConsole from "./components/AgentConsole";
import ContractsView from "./components/ContractsView";
import ReconcileView from "./components/ReconcileView";

function App() {
  const [tab, setTab] = useState<"contracts" | "reconcile">("contracts");
  const [auth, setAuth] = useState("");

  useEffect(() => {
    const saved = localStorage.getItem("AUTH") || "";
    setAuth(saved);
  }, []);

  function saveAuth(v: string) {
    const value = v.trim().startsWith("Bearer ") ? v.trim() : v.trim() ? `Bearer ${v.trim()}` : "";
    setAuth(value);
    if (value) localStorage.setItem("AUTH", value);
    else localStorage.removeItem("AUTH");
    window.dispatchEvent(new CustomEvent("agent-status", { detail: "Auth updated." }));
  }

  return (
    <div style={{ fontFamily: "system-ui, Arial", padding: 16 }}>
      <h2>Agentic AI Investment Demo</h2>

      <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12 }}>
        <div>
          <label>
            API Key:
            <input
              type="text"
              value={auth}
              onChange={(e) => setAuth(e.target.value)}
              onBlur={(e) => saveAuth(e.target.value)}
              placeholder="Bearer <token> or raw token"
              style={{ width: 420, marginLeft: 8 }}
            />
          </label>
        </div>
        <button onClick={() => saveAuth(auth)}>Save</button>
        <div style={{ color: "#666" }}>Used as Authorization for backend proxy.</div>
      </div>

      <div style={{ marginBottom: 12 }}>
        <button onClick={() => setTab("contracts")} disabled={tab === "contracts"}>
          Contracts
        </button>
        <button onClick={() => setTab("reconcile")} style={{ marginLeft: 8 }} disabled={tab === "reconcile"}>
          Reconciliation
        </button>
      </div>

      {tab === "contracts" ? <ContractsView /> : <ReconcileView />}

      <div style={{ marginTop: 24 }}>
        <AgentConsole />
      </div>
    </div>
  );
}

export default App;
