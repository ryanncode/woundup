export enum YTPlayerState {
  UNSTARTED = -1,
  ENDED = 0,
  PLAYING = 1,
  PAUSED = 2,
  BUFFERING = 3,
  CUED = 5,
}

export interface YTVideoData {
  video_id?: string;
  title?: string;
  author?: string;
}

export interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  nextVideo: () => void;
  previousVideo: () => void;
  playVideoAt: (index: number) => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  getVolume: () => number;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  getPlayerState: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlaylist: () => string[] | null;
  getPlaylistIndex: () => number;
  getVideoData: () => YTVideoData;
  loadPlaylist: (config: {
    list: string;
    listType?: "playlist";
    index?: number;
    startSeconds?: number;
  }) => void;
  cuePlaylist: (config: {
    list: string;
    listType?: "playlist";
    index?: number;
    startSeconds?: number;
  }) => void;
  loadVideoById: (config: { videoId: string; startSeconds?: number }) => void;
  cueVideoById: (config: { videoId: string; startSeconds?: number }) => void;
  destroy: () => void;
}

export interface YTPlayerOptions {
  height?: string | number;
  width?: string | number;
  host?: string;
  videoId?: string;
  playerVars?: Record<string, string | number>;
  events?: {
    onReady?: (event: { target: YTPlayerInstance }) => void;
    onStateChange?: (event: {
      target: YTPlayerInstance;
      data: number;
    }) => void;
    onError?: (event: { target: YTPlayerInstance; data: number }) => void;
  };
}

interface YTGlobal {
  Player: new (
    element: HTMLElement | string,
    options: YTPlayerOptions,
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YT_API_SCRIPT_SRC = "https://www.youtube.com/iframe_api";
const YT_API_TIMEOUT_MS = 10_000;

let apiPromise: Promise<YTGlobal> | null = null;

/** Clears cached promise and removes any stalled/failed script tag so the next load retries cleanly. */
export function resetYouTubeIframeApi(): void {
  apiPromise = null;
  if (typeof document !== "undefined") {
    document
      .querySelectorAll<HTMLScriptElement>(`script[src="${YT_API_SCRIPT_SRC}"]`)
      .forEach((s) => s.remove());
  }
}

export function loadYouTubeIframeApi(): Promise<YTGlobal> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("YouTube IFrame API requires a browser."));
  }

  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }

  if (apiPromise) {
    return apiPromise;
  }

  apiPromise = new Promise<YTGlobal>((resolve, reject) => {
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
      resetYouTubeIframeApi();
      reject(new Error(message));
    };

    const succeed = (yt: YTGlobal) => {
      if (settled) return;
      settled = true;
      cleanupTimers();
      resolve(yt);
    };

    // Remove any stale script left behind by an aborted load or prior tab suspend
    document
      .querySelectorAll<HTMLScriptElement>(`script[src="${YT_API_SCRIPT_SRC}"]`)
      .forEach((s) => s.remove());

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      if (window.YT?.Player) {
        succeed(window.YT);
      } else {
        fail("YouTube IFrame API loaded without YT.Player.");
      }
    };

    // Fallback poll in case YT.Player finishes initializing without triggering our callback
    pollTimer = setInterval(() => {
      if (window.YT?.Player) {
        succeed(window.YT);
      }
    }, 250);

    timeoutTimer = setTimeout(() => {
      fail("YouTube player API timed out. Check connection or reload the player.");
    }, YT_API_TIMEOUT_MS);

    const script = document.createElement("script");
    script.src = YT_API_SCRIPT_SRC;
    script.async = true;
    script.onerror = () => {
      fail("Failed to load YouTube IFrame API script.");
    };
    document.head.appendChild(script);
  });

  return apiPromise;
}

export function describeYouTubeError(code: number): string {
  switch (code) {
    case 2:
      return "Invalid YouTube playlist or video ID.";
    case 5:
      return "HTML5 player playback error.";
    case 100:
      return "Video or playlist removed or marked private.";
    case 101:
    case 150:
      return "Owner disabled embedded playback for this item.";
    default:
      return `YouTube player error (code ${code}).`;
  }
}
