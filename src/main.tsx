import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

// Simple fetch wrapper to add Authorization automatically
const origFetch = window.fetch;
window.fetch = (input: any, init?: RequestInit) => {
  const headers = new Headers(init?.headers || {});
  const auth = localStorage.getItem("AUTH") || "";
  if (auth && !headers.has("authorization")) headers.set("authorization", auth);
  return origFetch(input, { ...init, headers });
};

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
