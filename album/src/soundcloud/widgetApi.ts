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
  skip: (soundIndex: number) => void;
  next: () => void;
  prev: () => void;
  getPosition: (callback: (ms: number) => void) => void;
  getDuration: (callback: (ms: number) => void) => void;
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

let scApiPromise: Promise<SCGlobal> | null = null;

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
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://w.soundcloud.com/player/api.js"]',
    );

    const finish = () => {
      if (window.SC?.Widget) {
        resolve(window.SC);
      } else {
        scApiPromise = null;
        reject(new Error("SoundCloud Widget API loaded without SC.Widget."));
      }
    };

    if (existing) {
      if (window.SC?.Widget) {
        resolve(window.SC);
        return;
      }
      existing.addEventListener("load", finish, { once: true });
      existing.addEventListener(
        "error",
        () => {
          scApiPromise = null;
          reject(new Error("Failed to load SoundCloud Widget API script."));
        },
        { once: true },
      );
      return;
    }

    const script = document.createElement("script");
    script.src = "https://w.soundcloud.com/player/api.js";
    script.async = true;
    script.addEventListener("load", finish, { once: true });
    script.addEventListener(
      "error",
      () => {
        scApiPromise = null;
        reject(new Error("Failed to load SoundCloud Widget API script."));
      },
      { once: true },
    );
    document.head.appendChild(script);
  });

  return scApiPromise;
}
