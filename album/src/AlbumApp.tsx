"use client";

import { useEffect, useRef, useState } from "react";
import { AlbumShell } from "./components/AlbumShell";
import { useAlbumStore } from "./store/useAlbumStore";
import { subscribeToTabChanges } from "./sync/tabSync";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function AlbumApp() {
  const hydrate = useAlbumStore((s) => s.hydrate);
  const syncFromOtherTab = useAlbumStore((s) => s.syncFromOtherTab);
  const setOnlineStatus = useAlbumStore((s) => s.setOnlineStatus);
  const checkDiskForExternalChanges = useAlbumStore(
    (s) => s.checkDiskForExternalChanges,
  );
  const isPlaying = useAlbumStore((s) => s.isPlaying);
  const keepScreenAwake = useAlbumStore((s) => s.settings.keepScreenAwake);

  const installPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [installPromptAvailable, setInstallPromptAvailable] = useState(false);
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    return subscribeToTabChanges((msg) => {
      void syncFromOtherTab(msg.scope);
    });
  }, [syncFromOtherTab]);

  useEffect(() => {
    const handleOnline = () => setOnlineStatus(true);
    const handleOffline = () => setOnlineStatus(false);
    const syncConnectivity = () => {
      if (typeof navigator !== "undefined") {
        setOnlineStatus(navigator.onLine);
      }
    };
    const handleFocus = () => {
      syncConnectivity();
      void checkDiskForExternalChanges();
    };
    const handlePageShow = () => {
      syncConnectivity();
      void checkDiskForExternalChanges();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        syncConnectivity();
      }
    };
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      installPromptRef.current = e as BeforeInstallPromptEvent;
      setInstallPromptAvailable(true);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("pageshow", handlePageShow);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("pageshow", handlePageShow);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
    };
  }, [setOnlineStatus, checkDiskForExternalChanges]);

  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    if (process.env.NODE_ENV === "development") {
      // Unregister any leftover /album/ worker from an earlier local static preview so it cannot serve stale dev chunks.
      void navigator.serviceWorker
        .getRegistrations()
        .then((registrations) => {
          for (const reg of registrations) {
            if (reg.scope.includes("/album/")) {
              void reg.unregister();
            }
          }
        })
        .catch(() => {});
      if ("caches" in window) {
        void caches
          .keys()
          .then((keys) => {
            for (const key of keys) {
              if (key.startsWith("woundup-album-")) {
                void caches.delete(key);
              }
            }
          })
          .catch(() => {});
      }
      return;
    }

    let cancelled = false;
    navigator.serviceWorker
      .register("/album/sw.js", {
        scope: "/album/",
        updateViaCache: "none",
      })
      .then((registration) => {
        if (cancelled) return;
        if (registration.waiting) {
          waitingWorkerRef.current = registration.waiting;
          setSwUpdateReady(true);
        }
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          if (!worker) return;
          worker.addEventListener("statechange", () => {
            if (
              worker.state === "installed" &&
              navigator.serviceWorker.controller
            ) {
              waitingWorkerRef.current = worker;
              setSwUpdateReady(true);
            }
          });
        });
      })
      .catch(() => {
        // Non-fatal if SW registration fails in non-HTTPS contexts
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Keep the screen awake while audio is actively playing when enabled
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof document === "undefined" ||
      !("wakeLock" in navigator)
    ) {
      return;
    }

    const shouldHoldLock = keepScreenAwake && isPlaying;
    let cancelled = false;

    const releaseWakeLock = () => {
      const sentinel = wakeLockRef.current;
      wakeLockRef.current = null;
      setWakeLockActive(false);
      if (sentinel && !sentinel.released) {
        void sentinel.release().catch(() => {});
      }
    };

    const requestWakeLock = () => {
      if (
        cancelled ||
        !shouldHoldLock ||
        document.visibilityState !== "visible" ||
        wakeLockRef.current
      ) {
        return;
      }
      void navigator.wakeLock
        .request("screen")
        .then((sentinel) => {
          if (cancelled) {
            void sentinel.release().catch(() => {});
            return;
          }
          wakeLockRef.current = sentinel;
          setWakeLockActive(true);
          sentinel.addEventListener("release", () => {
            if (wakeLockRef.current === sentinel) {
              wakeLockRef.current = null;
              setWakeLockActive(false);
            }
          });
        })
        .catch(() => {
          // Browser may reject in battery-saver or unsupported contexts
        });
    };

    if (!shouldHoldLock) {
      releaseWakeLock();
      return;
    }

    requestWakeLock();

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        requestWakeLock();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      releaseWakeLock();
    };
  }, [keepScreenAwake, isPlaying]);

  async function handlePromptInstall() {
    const promptEvent = installPromptRef.current;
    if (!promptEvent) return;
    await promptEvent.prompt();
    await promptEvent.userChoice;
    installPromptRef.current = null;
    setInstallPromptAvailable(false);
  }

  function handleReloadForSwUpdate() {
    const waiting = waitingWorkerRef.current;
    if (waiting) {
      waiting.postMessage({ type: "SKIP_WAITING" });
    }
    window.location.reload();
  }

  return (
    <AlbumShell
      installPromptAvailable={installPromptAvailable}
      onPromptInstall={handlePromptInstall}
      swUpdateReady={swUpdateReady}
      onReloadForSwUpdate={handleReloadForSwUpdate}
      wakeLockActive={wakeLockActive}
    />
  );
}
