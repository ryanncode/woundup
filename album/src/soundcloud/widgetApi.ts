import {
  buildSoundCloudAlbumId,
  isSoundCloudSetUrl,
  sanitizeSoundCloudUrl,
} from "../types/schema";

export interface ParsedSoundCloudInput {
  soundcloudUrl: string;
  sourceUrl: string;
  canonicalId: string;
  isSet: boolean;
}

export function parseSoundCloudInput(
  rawInput: string,
): ParsedSoundCloudInput | null {
  const safe = sanitizeSoundCloudUrl(rawInput);
  if (!safe) return null;
  return {
    soundcloudUrl: safe,
    sourceUrl: safe,
    canonicalId: buildSoundCloudAlbumId(safe),
    isSet: isSoundCloudSetUrl(safe),
  };
}

export function buildSoundCloudEmbedUrl(
  soundcloudUrl: string,
  options?: { autoPlay?: boolean },
): string {
  const safe = sanitizeSoundCloudUrl(soundcloudUrl);
  if (!safe) return "";
  const params = new URLSearchParams({
    url: safe,
    color: "#14b8a6",
    auto_play: options?.autoPlay ? "true" : "false",
    hide_related: "true",
    show_comments: "false",
    show_user: "true",
    show_reposts: "false",
    show_teaser: "false",
    visual: "true",
  });
  return `https://w.soundcloud.com/player/?${params.toString()}`;
}

export interface SCProgressData {
  currentPosition: number;
  relativePosition: number;
  loadedProgress: number;
}

export interface SCSoundObject {
  id?: number;
  title?: string;
  duration?: number;
  permalink_url?: string;
}

export interface SCWidgetInstance {
  bind: (
    event: string,
    listener: (data?: SCProgressData) => void,
  ) => void;
  unbind: (event: string) => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seekTo: (milliseconds: number) => void;
  setVolume?: (volume: number) => void;
  getVolume?: (callback: (volume: number) => void) => void;
  skip: (soundIndex: number) => void;
  next: () => void;
  prev: () => void;
  getPosition: (callback: (ms: number) => void) => void;
  getDuration: (callback: (ms: number) => void) => void;
  getCurrentSound?: (callback: (sound: SCSoundObject | null) => void) => void;
  getCurrentSoundIndex: (callback: (index: number) => void) => void;
  getSounds: (callback: (sounds: SCSoundObject[]) => void) => void;
  isPaused: (callback: (paused: boolean) => void) => void;
}

interface SCGlobal {
  Widget: {
    (iframe: HTMLIFrameElement | string): SCWidgetInstance;
    Events: {
      READY: string;
      PLAY: string;
      PAUSE: string;
      FINISH: string;
      PLAY_PROGRESS: string;
      ERROR: string;
    };
  };
}

declare global {
  interface Window {
    SC?: SCGlobal;
  }
}

const SC_API_SCRIPT_SRC = "https://w.soundcloud.com/player/api.js";
const SC_API_TIMEOUT_MS = 10_000;

let scApiPromise: Promise<SCGlobal> | null = null;

/** Clears cached promise and removes any stalled/failed script tag so the next load retries cleanly. */
export function resetSoundCloudWidgetApi(): void {
  scApiPromise = null;
  if (typeof document !== "undefined") {
    document
      .querySelectorAll<HTMLScriptElement>(`script[src="${SC_API_SCRIPT_SRC}"]`)
      .forEach((s) => s.remove());
  }
}

export function loadSoundCloudWidgetApi(): Promise<SCGlobal> {
  if (typeof window === "undefined") {
    return Promise.reject(
      new Error("SoundCloud Widget API requires a browser."),
    );
  }

  if (window.SC?.Widget) {
    return Promise.resolve(window.SC);
  }

  if (scApiPromise) {
    return scApiPromise;
  }

  scApiPromise = new Promise<SCGlobal>((resolve, reject) => {
    let settled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanupTimers = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (timeoutTimer) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
    };

    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanupTimers();
      resetSoundCloudWidgetApi();
      reject(new Error(message));
    };

    const succeed = (sc: SCGlobal) => {
      if (settled) return;
      settled = true;
      cleanupTimers();
      resolve(sc);
    };

    // Remove any stale script left behind by an aborted load or prior tab suspend
    document
      .querySelectorAll<HTMLScriptElement>(`script[src="${SC_API_SCRIPT_SRC}"]`)
      .forEach((s) => s.remove());

    pollTimer = setInterval(() => {
      if (window.SC?.Widget) {
        succeed(window.SC);
      }
    }, 250);

    timeoutTimer = setTimeout(() => {
      fail("SoundCloud player API timed out. Check connection or reload the player.");
    }, SC_API_TIMEOUT_MS);

    const script = document.createElement("script");
    script.src = SC_API_SCRIPT_SRC;
    script.async = true;
    script.addEventListener(
      "load",
      () => {
        if (window.SC?.Widget) {
          succeed(window.SC);
        } else {
          fail("SoundCloud Widget API loaded without SC.Widget.");
        }
      },
      { once: true },
    );
    script.addEventListener(
      "error",
      () => {
        fail("Failed to load SoundCloud Widget API script.");
      },
      { once: true },
    );
    document.head.appendChild(script);
  });

  return scApiPromise;
}
