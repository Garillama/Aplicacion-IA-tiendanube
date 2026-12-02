import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { tauriApi } from "./lib/api";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App api={tauriApi} />
  </StrictMode>
);
