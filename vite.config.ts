import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import svgr from "vite-plugin-svgr";
import path from "path";

export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    svgr({
      svgrOptions: {
        icon: true,
        exportType: "named",
        namedExport: "ReactComponent",
      },
    }),
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  // Drop console/debugger in production — must be top-level, NOT inside build{}
  esbuild: mode === "production"
    ? { drop: ["console", "debugger"], legalComments: "none" }
    : {},
  // Pre-bundle heavy deps so Vite dev server doesn't re-transform them on every cold start
  optimizeDeps: {
    include: [
      "react", "react-dom", "react-router-dom",
      "@supabase/supabase-js", "lucide-react", "sonner",
      "firebase/app", "firebase/auth",
    ],
  },
  build: {
  // Inline-limit: 8 KB keeps small SVG icons/fonts in the JS bundle (saves a round-trip)
  // without bloating the bundle with larger assets.
  assetsInlineLimit: 8192,
    sourcemap: false,
    minify: "terser",
    terserOptions: {
      compress: { drop_console: true, drop_debugger: true, passes: 2, pure_funcs: ["console.log", "console.info", "console.debug", "console.warn"] },
      mangle: { toplevel: true },
      format: { comments: false },
    },
    cssMinify: true,
    cssCodeSplit: true,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 500,
    target: "es2017",
    rollupOptions: {
      treeshake: {
        // Only mark node_modules as side-effect-free when they don't match known exceptions.
        // NEVER mark src/ files as side-effect-free — module-level code in our own files
        // (Supabase client init, event listeners, polyfills) must always be preserved.
        moduleSideEffects: (id) => {
          // Always keep CSS, SW, and polyfill side-effects
          if (id.endsWith(".css") || id.includes("sw.js") || id.includes("polyfill")) return true;
          // Keep Sentry side-effects (it patches globals on import)
          if (id.includes("@sentry")) return true;
          // CRITICAL: always keep side-effects in our own source files
          if (!id.includes("node_modules")) return true;
          return false;
        },
        // Do NOT set propertyReadSideEffects or tryCatchDeoptimization to false —
        // those settings can incorrectly strip try/catch blocks and property accesses
        // that have real runtime effects (e.g. Supabase client init, error handling).
      },
      output: {
        // Deterministic chunk names — improves long-term CDN caching
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
        manualChunks(id) {
          // Core React runtime — loaded first, cached forever
          if (id.includes("node_modules/react/") ||
              id.includes("node_modules/react-dom/") ||
              id.includes("node_modules/scheduler/")) {
            return "react-vendor";
          }
          // Routing
          if (id.includes("node_modules/react-router")) {
            return "router";
          }
          // Supabase SDK — large, rarely changes
          if (id.includes("node_modules/@supabase")) {
            return "supabase";
          }
          // shadcn/ui + Radix primitives
          if (id.includes("node_modules/@radix-ui") ||
              id.includes("node_modules/class-variance-authority") ||
              id.includes("node_modules/clsx") ||
              id.includes("node_modules/tailwind-merge")) {
            return "ui-vendor";
          }
          // Lucide icons — tree-shaken but keep in own chunk so icons cache independently
          if (id.includes("node_modules/lucide-react")) {
            return "icons";
          }
          // Charts / data-viz (recharts) — only on analytics/studio pages
          if (id.includes("node_modules/recharts") ||
              id.includes("node_modules/d3-")) {
            return "charts";
          }
          // Motion (Framer Motion fork) — heavy animation lib, only on animated pages
          if (id.includes("node_modules/motion") ||
              id.includes("node_modules/framer-motion")) {
            return "motion";
          }
          // video-react — legacy player component, load on-demand
          if (id.includes("node_modules/video-react")) {
            return "video-react";
          }
          // date-fns — large date utility
          if (id.includes("node_modules/date-fns")) {
            return "date-fns";
          }
          // Sentry — error monitoring, never on the critical path
          if (id.includes("node_modules/@sentry")) {
            return "sentry";
          }
          // Firebase Auth — loaded only when the auth flow is triggered
          if (id.includes("node_modules/firebase")) {
            return "firebase-auth";
          }
          // Everything else in node_modules
          if (id.includes("node_modules/")) {
            return "vendor";
          }
        },
      },
    },
  },
}));
