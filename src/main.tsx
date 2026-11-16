// Composition root: the only file that may depend on every area. It chooses implementations
// (real or fake providers, storage) and hands them to the UI.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
