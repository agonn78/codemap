import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import { IS_SAFARI, PLATFORM } from "./utils/platform";
import "./app/app.css";

document.documentElement.dataset.platform = PLATFORM;
if (IS_SAFARI) document.documentElement.dataset.browser = "safari";

const root = document.getElementById("root");
if (!root) throw new Error("Élément racine introuvable.");

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {
      // The application remains usable without the optional PWA cache.
    });
  });
}

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);