"use client";

import { useEffect, useRef, useState } from "react";
import { AlbumShell } from "./components/AlbumShell";
import { useAlbumStore } from "./store/useAlbumStore";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function AlbumApp() {
  const hydrate = useAlbumStore((s) => s.hydrate);
  const setOnlineStatus = useAlbumStore((s) => s.setOnlineStatus);
  const checkDiskForExternalChanges = useAlbumStore(
    (s) => s.checkDiskForExternalChanges,
  );

  const installPromptRef = useRef<BeforeInstallPromptEvent | null>(null);
  const [installPromptAvailable, setInstallPromptAvailable] = useState(false);
  const [swUpdateReady, setSwUpdateReady] = useState(false);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    const handleOnline = () => setOnlineStatus(true);
    const handleOffline = () => setOnlineStatus(false);
    const handleFocus = () => {
      void checkDiskForExternalChanges();
    };
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      installPromptRef.current = e as BeforeInstallPromptEvent;
      setInstallPromptAvailable(true);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("focus", handleFocus);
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
    />
  );
}
