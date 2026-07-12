import React, { Suspense, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Toaster } from '@/components/ui/sonner';
import { toast } from 'sonner';
import { AuthProvider, useAuth } from '@/contexts/AuthContext';

import { ThemeProvider } from '@/contexts/ThemeContext';
import { UploadProvider } from '@/contexts/UploadContext';
import { routes } from './routes';
import ErrorBoundary from '@/components/common/ErrorBoundary';
import MaintenancePage from '@/pages/MaintenancePage';
import { supabase } from '@/db/supabase';
import NetworkStatusBanner from '@/components/common/NetworkStatusBanner';
import { useNetworkStatus } from '@/hooks/useNetworkStatus';
import OnboardingModal from '@/components/onboarding/OnboardingModal';

// Shown while lazy-loaded page chunks are downloading.
// Uses a pulsing skeleton so the screen never appears black/broken.
const PageFallback = () => (
  <div className="min-h-screen w-full bg-background flex flex-col">
    {/* Nav bar skeleton */}
    <div className="h-14 w-full border-b border-border bg-background/80 flex items-center px-4 gap-3 shrink-0">
      <div className="h-7 w-7 rounded-full bg-muted animate-pulse" />
      <div className="h-5 w-28 rounded-md bg-muted animate-pulse" />
      <div className="flex-1" />
      <div className="h-8 w-8 rounded-full bg-muted animate-pulse hidden md:block" />
      <div className="h-8 w-8 rounded-full bg-muted animate-pulse" />
    </div>
    {/* Content area skeleton */}
    <div className="flex flex-1 overflow-hidden">
      {/* Sidebar skeleton (desktop only) */}
      <div className="hidden md:flex flex-col w-56 shrink-0 border-r border-border gap-2 p-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-9 rounded-lg bg-muted animate-pulse" style={{ opacity: 1 - i * 0.1 }} />
        ))}
      </div>
      {/* Main feed skeleton */}
      <div className="flex-1 p-4 overflow-hidden">
        {/* Category chips */}
        <div className="flex gap-2 mb-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-8 w-20 rounded-full bg-muted animate-pulse shrink-0" />
          ))}
        </div>
        {/* Video grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex flex-col gap-2">
              <div className="aspect-video rounded-xl bg-muted animate-pulse" />
              <div className="flex gap-2">
                <div className="h-9 w-9 rounded-full bg-muted animate-pulse shrink-0" />
                <div className="flex-1 flex flex-col gap-1.5 pt-0.5">
                  <div className="h-3.5 w-full rounded bg-muted animate-pulse" />
                  <div className="h-3 w-3/4 rounded bg-muted animate-pulse" />
                  <div className="h-3 w-1/2 rounded bg-muted animate-pulse" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>
);

// ── Auth error detector ──────────────────────────────────────────────────────
// Supabase / medo.dev redirects back to the app with ?error=...&error_description=...
// query params when SSO fails. This component detects them, shows a toast, and
// strips the params from the URL so the user sees a clean address bar.
const AuthErrorDetector: React.FC = () => {
  const location = useLocation();

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const errorCode  = params.get('error_code') ?? params.get('error') ?? '';
    const errorDesc  = params.get('error_description') ?? '';

    if (!errorCode) return;

    // Build a human-friendly message
    let message = 'Google sign-in failed. Please try again.';
    const combined = (errorCode + ' ' + errorDesc).toLowerCase();

    if (combined.includes('no email') || combined.includes('email')) {
      message = 'Google sign-in failed: your Google account did not share an email address. Please allow email access and try again.';
    } else if (combined.includes('access_denied') || combined.includes('cancelled') || combined.includes('user_cancelled')) {
      message = 'Google sign-in was cancelled.';
    } else if (combined.includes('offline') || combined.includes('network')) {
      message = 'Google sign-in failed due to a network error. Please try again.';
    } else if (errorDesc) {
      // Decode and humanise the raw description
      message = `Sign-in failed: ${decodeURIComponent(errorDesc.replace(/\+/g, ' '))}`;
    }

    toast.error(message, { duration: 6000 });

    // Strip error params from the URL without reloading the page
    const clean = new URLSearchParams(location.search);
    ['error', 'error_code', 'error_description'].forEach(k => clean.delete(k));
    const newSearch = clean.toString();
    window.history.replaceState(
      {},
      '',
      location.pathname + (newSearch ? `?${newSearch}` : '') + location.hash
    );
  }, [location.search]);  // re-run only when search changes

  return null;
};

// ── Offline queue flush on reconnect ────────────────────────────────────────
const OfflineQueueFlusher: React.FC = () => {
  const network  = useNetworkStatus();
  const flushing = useRef(false);

  useEffect(() => {
    if (network === 'online' && !flushing.current) {
      flushing.current = true;
      import('@/lib/offlineQueue').then(({ flushQueue }) => {
        flushQueue(supabase).finally(() => { flushing.current = false; });
      });
    }
  }, [network]);

  return null;
};

interface MaintenanceState {
  is_active:        boolean;
  title:            string;
  description:      string;
  estimated_return: string;
}

// Renders children immediately. Checks maintenance status in the background
// and overlays a maintenance page only if the feature is active.
const MaintenanceGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { profile } = useAuth();
  const [maint, setMaint] = useState<MaintenanceState | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const { data } = await supabase
          .from('maintenance_settings')
          .select('is_active,title,description,estimated_return')
          .eq('id', '00000000-0000-0000-0000-000000000001')
          .maybeSingle();
        setMaint(data as MaintenanceState | null);
      } catch {
        // Table may not exist or network may be down — treat as no maintenance
        setMaint(null);
      }
    })();
  }, []);

  // Never block rendering — check runs in background
  const isAdmin = profile?.role === 'admin';
  if (maint?.is_active && !isAdmin) {
    return (
      <MaintenancePage
        title={maint.title}
        description={maint.description}
        estimatedReturn={maint.estimated_return || undefined}
      />
    );
  }

  return <>{children}</>;
};

// ── Onboarding gate ──────────────────────────────────────────────────────────
//
// Placement: INSIDE <Router> so OnboardingModal can call useNavigate().
// OnboardingModal renders itself into document.body via createPortal (z-[99999]).
//
// ONBOARDING CONDITIONS (ANY of these triggers onboarding):
//   • onboarding_completed !== true
//   • display_name is null/empty/placeholder ('User', 'user', 'unknown', …)
//   • username is null/empty/placeholder
const PLACEHOLDER_DISPLAY = new Set(['user','unknown','guest','default','anonymous','placeholder']);
const PLACEHOLDER_USERNAME = new Set(['user','unknown','guest','default','anonymous','placeholder']);

const needsOnboardingCheck = (profile: { onboarding_completed?: boolean; display_name?: string | null; username?: string | null }) => {
  if (profile.onboarding_completed !== true) return true;
  const dn = (profile.display_name ?? '').trim();
  const un = (profile.username     ?? '').trim();
  if (!dn || PLACEHOLDER_DISPLAY.has(dn.toLowerCase())) return true;
  if (!un || PLACEHOLDER_USERNAME.has(un.toLowerCase())) return true;
  return false;
};

const OnboardingGate: React.FC = () => {
  const { user, profile, loading } = useAuth();

  // Auth still resolving — do NOT block the app shell with a full-screen splash.
  // Cached profile (if any) and page skeletons keep the UI alive while auth resolves.
  if (loading) return null;

  // Not logged in — no gate needed.
  if (!user) return null;

  // Profile not yet in state after auth resolved. If the profile row is missing
  // (e.g. signup trigger silently failed), show the onboarding modal so the user
  // can set their display_name/username and create the profile. This keeps Google
  // sign-in users from entering the app with a blank/Gmail-derived identity.
  if (!profile) return <OnboardingModal onComplete={() => {}} />;

  // Profile loaded — decide whether onboarding is still needed.
  if (!needsOnboardingCheck(profile)) return null;

  // OnboardingModal renders itself into document.body via createPortal (z-[99999]).
  // It is unclosable (Escape blocked, backdrop click prevented, no X button).
  return <OnboardingModal onComplete={() => { /* patchProfile(onboarding_completed:true) inside modal re-evaluates gate */ }} />;
};

const App: React.FC = () => {
  useEffect(() => {
    // Startup performance marks: React has mounted and is about to render the app shell.
    performance.mark('app-shell-render');
    console.log('[Startup] App shell render time:', Math.round(performance.now()), 'ms');
  }, []);

  return (
    <ErrorBoundary label="App">
      <ThemeProvider>
        <AuthProvider>
          <UploadProvider>
            <Router>
              {/* OnboardingGate is INSIDE Router so useNavigate() works inside OnboardingModal.
                  It renders a React portal to document.body (z-[99999]) — visually covers
                  everything regardless of where it sits in the component tree. */}
              <OnboardingGate />
              <ErrorBoundary label="Page">
                <Suspense fallback={<PageFallback />}>
                  <AuthErrorDetector />
                  <OfflineQueueFlusher />
                  <NetworkStatusBanner />
                  <MaintenanceGate>
                    <Routes>
                      {routes.map((route, index) => (
                        <Route
                          key={index}
                          path={route.path}
                          element={
                            <ErrorBoundary label={route.path}>
                              {route.element}
                            </ErrorBoundary>
                          }
                        />
                      ))}
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                  </MaintenanceGate>
                </Suspense>
              </ErrorBoundary>
              <Toaster richColors position="top-right" />
            </Router>
          </UploadProvider>
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
};

export default App;
