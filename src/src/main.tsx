import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import { AppWrapper } from "./components/common/PageMeta.tsx";
import "./index.css";
import { resumePendingUploads } from "./services/backgroundUpload.ts";
import { initPerfMonitor } from "./lib/perfMonitor.ts";
import { sentryInit } from "./lib/sentry.ts";
import { toast } from "sonner";

// ── Sentry: must init before anything renders so early errors are captured ──
sentryInit();

// Start Web Vitals + error tracking before anything renders
initPerfMonitor();

// Resume any uploads that were interrupted by page refresh / browser crash
resumePendingUploads().catch(() => {});

// ── Service Worker registration + cache-busting update flow ─────────────────
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then(reg => {
        // Check for SW updates every 60 minutes
        setInterval(() => reg.update(), 60 * 60 * 1000);

        // Detect when a new SW has finished installing and is waiting to activate.
        // Tell it to skip waiting immediately, then reload once it takes control.
        const onUpdateFound = () => {
          const newWorker = reg.installing;
          if (!newWorker) return;
          newWorker.addEventListener('statechange', () => {
            if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
              // New SW is ready — send SKIP_WAITING so it activates immediately
              newWorker.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        };
        reg.addEventListener('updatefound', onUpdateFound);
      })
      .catch(() => { /* SW registration failed — app still works online */ });

    // When the SW activates and claims this page, it posts SW_UPDATED.
    // Show a non-intrusive toast and reload once user acknowledges (or auto after 5 s).
    let reloadPending = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloadPending) return;
      reloadPending = true;
      // Small delay so React has finished the current render cycle
      setTimeout(() => {
        toast('New version available', {
          description: 'Reloading to apply the latest update…',
          duration: 3000,
          onAutoClose: () => window.location.reload(),
          onDismiss:   () => window.location.reload(),
        });
      }, 500);
    });

    // Listen for SW messages (e.g. background sync ready)
    navigator.serviceWorker.addEventListener('message', event => {
      if (event.data?.type === 'SW_SYNC_QUEUE') {
        import('./lib/offlineQueue').then(({ flushQueue }) => {
          import('./db/supabase').then(({ supabase }) => flushQueue(supabase));
        });
      }
    });
  });
}

createRoot(document.getElementById("root")!).render(
  <AppWrapper>
    <App />
  </AppWrapper>
);
