import React from "react";
import Terminal, { TerminalOutput, ColorMode } from "react-terminal-ui";

// Minimal status-only console; shows concise agent status updates
const AgentConsole: React.FC = () => {
  const [msgs, setMsgs] = React.useState<string[]>([]);

  React.useEffect(() => {
    function handler(e: Event) {
      const ce = e as CustomEvent<string>;
      const msg = ce.detail;
      setMsgs((prev) => [...prev, msg]);
    }
    window.addEventListener("agent-status", handler as EventListener);
    return () => window.removeEventListener("agent-status", handler as EventListener);
  }, []);

  if (msgs.length === 0) return null; // no chrome; only status when present

  return (
    <div style={{ border: "1px solid #ddd" }}>
      <Terminal name="Status" height="160px" colorMode={ColorMode.Light}>
        {msgs.map((m, i) => (
          <TerminalOutput key={i}>{m}</TerminalOutput>
        ))}
      </Terminal>
    </div>
  );
};

export default AgentConsole;
