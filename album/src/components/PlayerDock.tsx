"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCheck,
  ChevronUp,
  ExternalLink,
  GripVertical,
  ListOrdered,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  Sun,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  EXTERNAL_PLATFORM_KEYS,
  isSoundCloudSetUrl,
  isValidYouTubePlaylistId,
  isValidYouTubeVideoId,
  sanitizeHttpUrl,
  type AlbumRecord,
  type GenrePlaylist,
} from "../types/schema";
import {
  buildSoundCloudEmbedUrl,
  loadSoundCloudWidgetApi,
  resetSoundCloudWidgetApi,
  type SCWidgetInstance,
} from "../soundcloud/widgetApi";
import {
  YTPlayerState,
  describeYouTubeError,
  loadYouTubeIframeApi,
  resetYouTubeIframeApi,
  type YTPlayerInstance,
  type YTPlayerOptions,
} from "../youtube/iframeApi";
import { stepLiveReorder, type RowBox } from "../rotation/dragReorder";
import { formatSessionDurationLabel } from "../rotation/scheduler";
import {
  buildSkippedTrackMatcher,
  findNextPlayableYouTubeIndex,
  findPrevPlayableYouTubeIndex,
  type SkippedTrackMatcher,
} from "../rotation/skipTracks";
import type { ActiveSessionBlock } from "../store/useAlbumStore";
import { AlbumArtwork, EXTERNAL_PLATFORM_META, formatDuration } from "./shared";

interface PlayerDockProps {
  currentAlbum: AlbumRecord | null;
  activePlaylist: GenrePlaylist | null;
  rotationScopeLabel?: string | null;
  wakeLockActive?: boolean;
  rotationQueue: string[];
  sessionBlock?: ActiveSessionBlock | null;
  albums: AlbumRecord[];
  isPlaying: boolean;
  playbackNonce: number;
  currentTrackIndex: number;
  totalTracks: number;
  currentTimeSeconds: number;
  trackDurationSeconds: number;
  resumeTrackIndex?: number;
  resumeTimeSeconds?: number;
  playerError: string | null;
  isOnline: boolean;
  skippedTrackUrls?: string[];
  onPlayStateChange: (isPlaying: boolean) => void;
  onPlaybackTick: (payload: {
    secondsDelta: number;
    trackIndex: number;
    trackTimeSeconds: number;
    totalTracks: number;
    trackDurationSeconds: number;
  }) => Promise<void>;
  onAlbumEnded: () => Promise<void>;
  onPlayerError: (message: string | null, errorCode?: number) => Promise<void>;
  onAlbumVerified: (albumId: string) => Promise<void>;
  onStepRotation: (
    direction: "next" | "prev",
    markCompleted?: boolean,
  ) => Promise<void>;
  onSelectQueueAlbum: (albumId: string) => void;
  onReorderQueue?: (orderedAlbumIds: string[]) => void;
  onMoveQueueAlbum?: (albumId: string, direction: "up" | "down") => void;
  onRemoveFromQueue?: (albumId: string) => void;
  onCurrentTrackChange?: (
    track: { url: string; label?: string } | null,
  ) => void;
}

function loadAlbumSource(
  player: YTPlayerInstance,
  album: AlbumRecord,
  startTrackIndex = 0,
  startSeconds = 0,
): boolean {
  const startSec = Math.max(0, Math.floor(startSeconds));
  const startIdx = Math.max(0, Math.floor(startTrackIndex));

  if (
    album.youtubePlaylistId &&
    isValidYouTubePlaylistId(album.youtubePlaylistId)
  ) {
    player.loadPlaylist({
      list: album.youtubePlaylistId.trim(),
      listType: "playlist",
      index: startIdx,
      startSeconds: startSec,
    });
    return true;
  }

  if (album.youtubeVideoId && isValidYouTubeVideoId(album.youtubeVideoId)) {
    player.loadVideoById({
      videoId: album.youtubeVideoId.trim(),
      startSeconds: startSec,
    });
    return true;
  }

  return false;
}

interface SkipGuardRef {
  current: { key: string; atMs: number } | null;
}

function checkAndSkipBlockedYouTubeTrack(params: {
  player: YTPlayerInstance;
  album: AlbumRecord | null;
  matcher: SkippedTrackMatcher;
  sessionKeyVal: string | null;
  guardRef: SkipGuardRef;
  onAlbumEnded: () => Promise<void>;
  onCurrentTrackChange?: (
    track: { url: string; label?: string } | null,
  ) => void;
}): boolean {
  const {
    player,
    album,
    matcher,
    sessionKeyVal,
    guardRef,
    onAlbumEnded,
    onCurrentTrackChange,
  } = params;
  if (!album?.youtubePlaylistId) {
    onCurrentTrackChange?.(null);
    return false;
  }
  try {
    const pl = player.getPlaylist();
    const idx = player.getPlaylistIndex();
    const videoData = player.getVideoData?.();
    const videoId =
      (videoData?.video_id && videoData.video_id.trim()) ||
      (pl && idx >= 0 && idx < pl.length ? pl[idx] : undefined);

    if (!videoId || !isValidYouTubeVideoId(videoId)) {
      return false;
    }

    if (matcher.hasAny && matcher.matchesYouTubeVideoId(videoId)) {
      const guardKey = `${sessionKeyVal ?? ""}::yt::${idx}::${videoId}`;
      const now = Date.now();
      if (
        guardRef.current?.key === guardKey &&
        now - guardRef.current.atMs < 1200
      ) {
        return true;
      }
      guardRef.current = { key: guardKey, atMs: now };

      if (pl && pl.length > 0 && idx >= 0) {
        const nextIdx = findNextPlayableYouTubeIndex(pl, idx + 1, matcher);
        if (nextIdx === "end") {
          player.stopVideo();
          void onAlbumEnded();
          return true;
        }
        player.playVideoAt(nextIdx);
        return true;
      }

      player.nextVideo();
      return true;
    }

    onCurrentTrackChange?.({
      url: `https://www.youtube.com/watch?v=${videoId}`,
      label: videoData?.title?.trim() || undefined,
    });
  } catch {
    // ignore transient iframe readiness errors
  }
  return false;
}

function checkAndSkipBlockedSoundCloudTrack(params: {
  widget: SCWidgetInstance;
  album: AlbumRecord | null;
  matcher: SkippedTrackMatcher;
  sessionKeyVal: string | null;
  guardRef: SkipGuardRef;
  getCurrentIndex: () => number;
  getSoundCount: () => number;
  clearPendingResume: () => void;
  onAlbumEnded: () => Promise<void>;
  onCurrentTrackChange?: (
    track: { url: string; label?: string } | null,
  ) => void;
}): void {
  const {
    widget,
    album,
    matcher,
    sessionKeyVal,
    guardRef,
    getCurrentIndex,
    getSoundCount,
    clearPendingResume,
    onAlbumEnded,
    onCurrentTrackChange,
  } = params;
  if (!album?.soundcloudUrl || !isSoundCloudSetUrl(album.soundcloudUrl)) {
    onCurrentTrackChange?.(null);
    return;
  }
  if (!widget.getCurrentSound) return;
  try {
    widget.getCurrentSound((sound) => {
      const trackUrl = sound?.permalink_url;
      if (!trackUrl) return;

      if (matcher.hasAny && matcher.matchesSoundCloudUrl(trackUrl)) {
        const idx = getCurrentIndex();
        const guardKey = `${sessionKeyVal ?? ""}::sc::${idx}::${trackUrl.toLowerCase()}`;
        const now = Date.now();
        if (
          guardRef.current?.key === guardKey &&
          now - guardRef.current.atMs < 1200
        ) {
          return;
        }
        guardRef.current = { key: guardKey, atMs: now };
        clearPendingResume();

        const count = getSoundCount();
        if (count > 0 && idx >= count - 1) {
          try {
            widget.pause();
          } catch {
            // ignore
          }
          void onAlbumEnded();
          return;
        }
        try {
          widget.next();
        } catch {
          // ignore
        }
        return;
      }

      onCurrentTrackChange?.({
        url: trackUrl,
        label: sound?.title?.trim() || undefined,
      });
    });
  } catch {
    // ignore transient widget readiness exceptions
  }
}

export function PlayerDock({
  currentAlbum,
  activePlaylist,
  rotationScopeLabel,
  wakeLockActive = false,
  rotationQueue,
  sessionBlock,
  albums,
  isPlaying,
  playbackNonce,
  currentTrackIndex,
  totalTracks,
  currentTimeSeconds,
  trackDurationSeconds,
  resumeTrackIndex = 0,
  resumeTimeSeconds = 0,
  playerError,
  isOnline,
  skippedTrackUrls,
  onPlayStateChange,
  onPlaybackTick,
  onAlbumEnded,
  onPlayerError,
  onAlbumVerified,
  onStepRotation,
  onSelectQueueAlbum,
  onReorderQueue,
  onMoveQueueAlbum,
  onRemoveFromQueue,
  onCurrentTrackChange,
}: PlayerDockProps) {
  const dockSectionRef = useRef<HTMLElement | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const scIframeRef = useRef<HTMLIFrameElement | null>(null);
  const scWidgetRef = useRef<SCWidgetInstance | null>(null);
  const scSoundCountRef = useRef<number>(0);
  const scCurrentIndexRef = useRef<number>(0);
  const scLastTickRef = useRef<number>(0);
  const scPendingResumeRef = useRef<{
    trackIndex: number;
    timeMs: number;
    startedAtMs: number;
  } | null>(null);
  const readyRef = useRef(false);
  const autoRetriedSessionRef = useRef<string | null>(null);
  const lastSkippedGuardRef = useRef<{ key: string; atMs: number } | null>(null);
  const verifiedRef = useRef<Set<string>>(new Set());
  const endTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [expandedVideo, setExpandedVideo] = useState(false);
  const [dockOffscreen, setDockOffscreen] = useState(false);
  const [liveTrackInfo, setLiveTrackInfo] = useState<{
    sessionKey: string | null;
    title: string | null;
  }>({ sessionKey: null, title: null });
  const [volume, setVolume] = useState(100);
  const [muted, setMuted] = useState(false);
  const [queueDrag, setQueueDrag] = useState<{
    draggedId: string;
    liveIds: string[];
  } | null>(null);
  const queueRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const queueDragIdsRef = useRef<{
    startIds: string[];
    latestIds: string[];
  } | null>(null);
  const onReorderQueueRef = useRef(onReorderQueue);
  useEffect(() => {
    onReorderQueueRef.current = onReorderQueue;
  }, [onReorderQueue]);

  const activeDraggedQueueId = queueDrag?.draggedId ?? null;

  useEffect(() => {
    if (!activeDraggedQueueId) return;

    const prevUserSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";

    const measureRects = (ids: string[]) => {
      const rects = new Map<string, RowBox>();
      for (const id of ids) {
        const el = queueRowRefs.current.get(id);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        rects.set(id, { top: r.top, bottom: r.bottom, height: r.height });
      }
      return rects;
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      const refState = queueDragIdsRef.current;
      if (!refState) return;
      const nextIds = stepLiveReorder(
        refState.latestIds,
        activeDraggedQueueId,
        moveEvent.clientY,
        measureRects(refState.latestIds),
      );
      const changed = nextIds.some((id, idx) => id !== refState.latestIds[idx]);
      if (changed) {
        refState.latestIds = nextIds;
        setQueueDrag({ draggedId: activeDraggedQueueId, liveIds: nextIds });
      }
    };

    const finishDrag = () => {
      const refState = queueDragIdsRef.current;
      queueDragIdsRef.current = null;
      setQueueDrag(null);
      if (
        refState &&
        refState.latestIds.some((id, idx) => id !== refState.startIds[idx])
      ) {
        onReorderQueueRef.current?.(refState.latestIds);
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", finishDrag);
    return () => {
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", finishDrag);
      window.removeEventListener("pointercancel", finishDrag);
    };
  }, [activeDraggedQueueId]);

  const displayQueue = queueDrag ? queueDrag.liveIds : rotationQueue;

  function startQueuePointerDrag(
    albumId: string,
    e: React.PointerEvent<HTMLButtonElement>,
  ) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (rotationQueue.length <= 1 || !onReorderQueue) return;
    e.preventDefault();
    e.stopPropagation();
    const startIds = [...rotationQueue];
    queueDragIdsRef.current = { startIds, latestIds: startIds };
    setQueueDrag({ draggedId: albumId, liveIds: startIds });
  }
  const [retryCount, setRetryCount] = useState(0);
  const [useNoCookie, setUseNoCookie] = useState(false);
  const [stalledState, setStalledState] = useState<{
    key: string | null;
    state: "buffering" | "unstarted";
  } | null>(null);
  const [loadState, setLoadState] = useState<{
    key: string | null;
    status: "loading" | "ready" | "stuck";
  }>({ key: null, status: "loading" });

  const sessionKey = currentAlbum ? `${currentAlbum.id}::${playbackNonce}` : null;
  const effectiveSessionKey = sessionKey
    ? `${sessionKey}::r${retryCount}::${useNoCookie ? "nc" : "std"}`
    : null;
  const activeStalledState =
    effectiveSessionKey && stalledState?.key === effectiveSessionKey
      ? stalledState.state
      : null;
  const playerStatus: "loading" | "ready" | "stuck" =
    !effectiveSessionKey || !isOnline
      ? "ready"
      : loadState.key === effectiveSessionKey
        ? loadState.status
        : "loading";
  const provider: "youtube" | "soundcloud" | null = currentAlbum
    ? currentAlbum.youtubePlaylistId || currentAlbum.youtubeVideoId
      ? "youtube"
      : currentAlbum.soundcloudUrl
        ? "soundcloud"
        : null
    : null;

  const skippedMatcher = useMemo(
    () => buildSkippedTrackMatcher(skippedTrackUrls ?? []),
    [skippedTrackUrls],
  );

  // Observe whether the top PlayerDock has scrolled out of view to reveal the fixed bottom mini-player
  useEffect(() => {
    const el = dockSectionRef.current;
    if (!el || !currentAlbum || typeof IntersectionObserver === "undefined") {
      setDockOffscreen(false);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setDockOffscreen(!entry.isIntersecting);
      },
      { threshold: 0.05 },
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      setDockOffscreen(false);
    };
  }, [currentAlbum]);

  const handleTrackChangeWithTitle = (
    track: { url: string; label?: string } | null,
  ) => {
    setLiveTrackInfo({
      sessionKey: effectiveSessionKey,
      title: track?.label?.trim() || null,
    });
    onCurrentTrackChange?.(track);
  };

  // Latest state/callback refs for YT.Player event handlers
  const callbacksRef = useRef({
    currentAlbum,
    resumeTrackIndex,
    resumeTimeSeconds,
    skippedMatcher,
    onPlayStateChange,
    onPlaybackTick,
    onAlbumEnded,
    onPlayerError,
    onAlbumVerified,
    onCurrentTrackChange: handleTrackChangeWithTitle,
  });

  useEffect(() => {
    callbacksRef.current = {
      currentAlbum,
      resumeTrackIndex,
      resumeTimeSeconds,
      skippedMatcher,
      onPlayStateChange,
      onPlaybackTick,
      onAlbumEnded,
      onPlayerError,
      onAlbumVerified,
      onCurrentTrackChange: handleTrackChangeWithTitle,
    };
  });

  const albumMap = useMemo(
    () => new Map(albums.map((a) => [a.id, a])),
    [albums],
  );

  // Mount a fresh YT.Player per sessionKey (so switching playlists/albums never lags behind),
  // and load the playlist/video inside onReady via loadPlaylist()/loadVideoById() instead of
  // /embed/videoseries, which can crash with "videoDetails is null" in Firefox.
  useEffect(() => {
    if (!effectiveSessionKey || !isOnline || provider !== "youtube") return;
    const hostEl = hostRef.current;
    const initialCb = callbacksRef.current;
    const targetAlbum = initialCb.currentAlbum;
    if (!hostEl || !targetAlbum) return;

    const hasValidSource =
      (targetAlbum.youtubePlaylistId &&
        isValidYouTubePlaylistId(targetAlbum.youtubePlaylistId)) ||
      (targetAlbum.youtubeVideoId &&
        isValidYouTubeVideoId(targetAlbum.youtubeVideoId));

    if (!hasValidSource) {
      setLoadState({ key: effectiveSessionKey, status: "ready" });
      void initialCb.onPlayerError("Invalid YouTube playlist or video ID.", 2);
      return;
    }

    let disposed = false;
    let localPlayer: YTPlayerInstance | null = null;
    let lastYtState: number = YTPlayerState.UNSTARTED;
    let readyWatchdog: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      if (!disposed && !readyRef.current) {
        setLoadState({ key: effectiveSessionKey, status: "stuck" });
      }
    }, 12_000);
    let playbackWatchdog: ReturnType<typeof setTimeout> | null = null;

    const clearPlaybackWatchdog = () => {
      if (playbackWatchdog) {
        clearTimeout(playbackWatchdog);
        playbackWatchdog = null;
      }
      if (!disposed) {
        setStalledState((prev) =>
          prev?.key === effectiveSessionKey ? null : prev,
        );
      }
    };

    const schedulePlaybackWatchdog = () => {
      clearPlaybackWatchdog();
      playbackWatchdog = setTimeout(() => {
        if (disposed) return;
        if (
          lastYtState === YTPlayerState.UNSTARTED ||
          lastYtState === YTPlayerState.BUFFERING
        ) {
          // Automatically retry once per album session before surfacing a stall banner
          if (sessionKey && autoRetriedSessionRef.current !== sessionKey) {
            autoRetriedSessionRef.current = sessionKey;
            setRetryCount((c) => c + 1);
            return;
          }
          setStalledState({
            key: effectiveSessionKey,
            state:
              lastYtState === YTPlayerState.BUFFERING
                ? "buffering"
                : "unstarted",
          });
        }
      }, 10_000);
    };

    const markReady = () => {
      if (readyWatchdog) {
        clearTimeout(readyWatchdog);
        readyWatchdog = null;
      }
      if (!disposed) {
        setLoadState({ key: effectiveSessionKey, status: "ready" });
      }
    };

    const origin =
      typeof window !== "undefined" &&
      window.location.origin &&
      window.location.origin !== "null"
        ? window.location.origin
        : "";

    const events: NonNullable<YTPlayerOptions["events"]> = {
      onReady: (ev) => {
        if (disposed) return;
        readyRef.current = true;
        markReady();
        const cb = callbacksRef.current;
        const activeAlb = cb.currentAlbum ?? targetAlbum;
        try {
          const initVol = ev.target.getVolume?.();
          if (typeof initVol === "number" && Number.isFinite(initVol)) {
            setVolume(Math.round(initVol));
          }
          if (typeof ev.target.isMuted === "function") {
            setMuted(Boolean(ev.target.isMuted()));
          }
        } catch {
          // ignore
        }
        try {
          const started = loadAlbumSource(
            ev.target,
            activeAlb,
            cb.resumeTrackIndex,
            cb.resumeTimeSeconds,
          );
          if (!started) {
            void cb.onPlayerError("Invalid YouTube playlist or video ID.", 2);
          } else {
            schedulePlaybackWatchdog();
          }
        } catch {
          // ignore transient readiness errors; watchdog/error banner handles recovery
        }
      },
      onStateChange: (ev) => {
        if (disposed) return;
        markReady();
        lastYtState = ev.data;
        const cb = callbacksRef.current;
        if (endTimerRef.current) {
          clearTimeout(endTimerRef.current);
          endTimerRef.current = null;
        }

        if (
          ev.data === YTPlayerState.PLAYING ||
          ev.data === YTPlayerState.PAUSED ||
          ev.data === YTPlayerState.CUED ||
          ev.data === YTPlayerState.ENDED
        ) {
          clearPlaybackWatchdog();
        } else if (ev.data === YTPlayerState.BUFFERING) {
          schedulePlaybackWatchdog();
        }

        if (
          ev.data === YTPlayerState.UNSTARTED ||
          ev.data === YTPlayerState.BUFFERING ||
          ev.data === YTPlayerState.CUED ||
          ev.data === YTPlayerState.PLAYING
        ) {
          const skipped = checkAndSkipBlockedYouTubeTrack({
            player: ev.target,
            album: cb.currentAlbum,
            matcher: cb.skippedMatcher,
            sessionKeyVal: effectiveSessionKey,
            guardRef: lastSkippedGuardRef,
            onAlbumEnded: cb.onAlbumEnded,
            onCurrentTrackChange: cb.onCurrentTrackChange,
          });
          if (skipped) return;
        }

        if (ev.data === YTPlayerState.PLAYING) {
          cb.onPlayStateChange(true);
          void cb.onPlayerError(null);
          const activeAlb = cb.currentAlbum;
          if (activeAlb && !verifiedRef.current.has(activeAlb.id)) {
            verifiedRef.current.add(activeAlb.id);
            void cb.onAlbumVerified(activeAlb.id);
          }
        } else if (ev.data === YTPlayerState.PAUSED) {
          cb.onPlayStateChange(false);
        } else if (ev.data === YTPlayerState.ENDED) {
          const activeAlb = cb.currentAlbum;
          if (!activeAlb) return;
          const pl = ev.target.getPlaylist();
          const idx = ev.target.getPlaylistIndex();
          const isSingleVideo = !activeAlb.youtubePlaylistId;
          const isLastTrackInPlaylist =
            Boolean(pl && pl.length > 0 && idx >= pl.length - 1);

          if (isSingleVideo || isLastTrackInPlaylist) {
            // Small grace period so YouTube internal track transitions don't misfire
            endTimerRef.current = setTimeout(() => {
              if (disposed) return;
              if (ev.target.getPlayerState() === YTPlayerState.ENDED) {
                void callbacksRef.current.onAlbumEnded();
              }
            }, 400);
          }
        }
      },
      onError: (ev) => {
        if (disposed) return;
        markReady();
        clearPlaybackWatchdog();
        const msg = describeYouTubeError(ev.data);
        void callbacksRef.current.onPlayerError(msg, ev.data);
      },
    };

    loadYouTubeIframeApi()
      .then((YT) => {
        if (disposed) return;
        const el = document.createElement("div");
        el.className = "w-full h-full";
        hostEl.innerHTML = "";
        hostEl.appendChild(el);

        localPlayer = new YT.Player(el, {
          width: "100%",
          height: "100%",
          ...(useNoCookie
            ? { host: "https://www.youtube-nocookie.com" }
            : {}),
          playerVars: {
            autoplay: 1,
            playsinline: 1,
            rel: 0,
            ...(origin ? { origin } : {}),
          },
          events,
        });
        playerRef.current = localPlayer;
      })
      .catch((err) => {
        if (!disposed) {
          if (readyWatchdog) {
            clearTimeout(readyWatchdog);
            readyWatchdog = null;
          }
          clearPlaybackWatchdog();
          setLoadState({ key: effectiveSessionKey, status: "stuck" });
          void callbacksRef.current.onPlayerError(
            err instanceof Error
              ? err.message
              : "Failed to initialize YouTube player.",
          );
        }
      });

    return () => {
      disposed = true;
      if (readyWatchdog) {
        clearTimeout(readyWatchdog);
        readyWatchdog = null;
      }
      if (playbackWatchdog) {
        clearTimeout(playbackWatchdog);
        playbackWatchdog = null;
      }
      if (endTimerRef.current) {
        clearTimeout(endTimerRef.current);
        endTimerRef.current = null;
      }
      if (localPlayer) {
        try {
          localPlayer.destroy();
        } catch {
          // ignore
        }
      }
      if (playerRef.current && playerRef.current !== localPlayer) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
      }
      playerRef.current = null;
      readyRef.current = false;
      hostEl.innerHTML = "";
    };
  }, [effectiveSessionKey, isOnline, provider, useNoCookie, sessionKey]);

  // Mount and bind the official SoundCloud Widget API for SoundCloud track/set sessions
  useEffect(() => {
    if (!effectiveSessionKey || !isOnline || provider !== "soundcloud") return;
    const iframeEl = scIframeRef.current;
    const targetAlbum = callbacksRef.current.currentAlbum;
    if (!iframeEl || !targetAlbum?.soundcloudUrl) return;

    let disposed = false;
    let readyWatchdog: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      if (!disposed && !readyRef.current) {
        setLoadState({ key: effectiveSessionKey, status: "stuck" });
      }
    }, 12_000);
    const markReady = () => {
      if (readyWatchdog) {
        clearTimeout(readyWatchdog);
        readyWatchdog = null;
      }
      if (!disposed) {
        setLoadState({ key: effectiveSessionKey, status: "ready" });
      }
    };
    let widget: SCWidgetInstance | null = null;
    let eventsRef:
      | {
          READY: string;
          PLAY: string;
          PAUSE: string;
          FINISH: string;
          PLAY_PROGRESS: string;
          ERROR: string;
        }
      | null = null;

    const isSet = isSoundCloudSetUrl(targetAlbum.soundcloudUrl);
    const initialResumeIdx = isSet
      ? Math.max(0, Math.floor(callbacksRef.current.resumeTrackIndex))
      : 0;
    const initialResumeMs = Math.max(
      0,
      Math.floor(callbacksRef.current.resumeTimeSeconds * 1000),
    );
    scPendingResumeRef.current =
      initialResumeIdx > 0 || initialResumeMs > 0
        ? {
            trackIndex: initialResumeIdx,
            timeMs: initialResumeMs,
            startedAtMs: Date.now(),
          }
        : null;

    scSoundCountRef.current = 0;
    scCurrentIndexRef.current = initialResumeIdx;
    scLastTickRef.current = Date.now();
    readyRef.current = false;

    const refreshSounds = (w: SCWidgetInstance) => {
      try {
        w.getSounds((sounds) => {
          if (!disposed && Array.isArray(sounds) && sounds.length > 0) {
            scSoundCountRef.current = sounds.length;
          }
        });
      } catch {
        // ignore widget readiness exceptions
      }
    };

    loadSoundCloudWidgetApi()
      .then((SC) => {
        if (disposed) return;
        eventsRef = SC.Widget.Events;
        widget = SC.Widget(iframeEl);
        scWidgetRef.current = widget;

        widget.bind(eventsRef.READY, () => {
          if (disposed || !widget) return;
          readyRef.current = true;
          markReady();
          const pending = scPendingResumeRef.current;
          try {
            widget.getSounds((sounds) => {
              if (disposed || !widget) return;
              if (Array.isArray(sounds) && sounds.length > 0) {
                scSoundCountRef.current = sounds.length;
              }
              const target = scPendingResumeRef.current;
              if (target && isSet && target.trackIndex > 0) {
                if (
                  scSoundCountRef.current === 0 ||
                  target.trackIndex < scSoundCountRef.current
                ) {
                  target.startedAtMs = Date.now();
                  scCurrentIndexRef.current = target.trackIndex;
                  try {
                    widget.skip(target.trackIndex);
                  } catch {
                    scPendingResumeRef.current = null;
                  }
                } else {
                  scPendingResumeRef.current = null;
                  scCurrentIndexRef.current = 0;
                }
              }
              try {
                widget.play();
              } catch {
                // ignore autoplay gesture restrictions
              }
            });
          } catch {
            if (pending && isSet && pending.trackIndex > 0) {
              try {
                widget.skip(pending.trackIndex);
              } catch {
                scPendingResumeRef.current = null;
              }
            }
            try {
              widget.play();
            } catch {
              // ignore autoplay gesture restrictions
            }
          }
        });

        widget.bind(eventsRef.PLAY, () => {
          if (disposed || !widget) return;
          readyRef.current = true;
          markReady();
          const cb = callbacksRef.current;
          if (endTimerRef.current) {
            clearTimeout(endTimerRef.current);
            endTimerRef.current = null;
          }
          scLastTickRef.current = Date.now();
          cb.onPlayStateChange(true);
          void cb.onPlayerError(null);
          if (scSoundCountRef.current === 0) {
            refreshSounds(widget);
          }
          try {
            widget.getCurrentSoundIndex((idx) => {
              if (disposed || !widget) return;
              if (typeof idx === "number" && idx >= 0) {
                scCurrentIndexRef.current = idx;
              }
              const pending = scPendingResumeRef.current;
              if (pending && idx === pending.trackIndex) {
                scPendingResumeRef.current = null;
                if (pending.timeMs > 0) {
                  try {
                    widget.seekTo(pending.timeMs);
                  } catch {
                    // ignore seek failures on restricted tracks
                  }
                }
              }
            });
          } catch {
            const pending = scPendingResumeRef.current;
            if (pending && pending.trackIndex === 0) {
              scPendingResumeRef.current = null;
              if (pending.timeMs > 0) {
                try {
                  widget.seekTo(pending.timeMs);
                } catch {
                  // ignore
                }
              }
            }
          }
          const activeAlb = cb.currentAlbum;
          if (activeAlb && isSoundCloudSetUrl(activeAlb.soundcloudUrl)) {
            checkAndSkipBlockedSoundCloudTrack({
              widget,
              album: activeAlb,
              matcher: cb.skippedMatcher,
              sessionKeyVal: effectiveSessionKey,
              guardRef: lastSkippedGuardRef,
              getCurrentIndex: () => scCurrentIndexRef.current,
              getSoundCount: () => scSoundCountRef.current,
              clearPendingResume: () => {
                scPendingResumeRef.current = null;
              },
              onAlbumEnded: cb.onAlbumEnded,
              onCurrentTrackChange: cb.onCurrentTrackChange,
            });
          } else {
            cb.onCurrentTrackChange?.(null);
          }
          if (activeAlb && !verifiedRef.current.has(activeAlb.id)) {
            verifiedRef.current.add(activeAlb.id);
            void cb.onAlbumVerified(activeAlb.id);
          }
        });

        widget.bind(eventsRef.PAUSE, () => {
          if (disposed) return;
          callbacksRef.current.onPlayStateChange(false);
        });

        widget.bind(eventsRef.PLAY_PROGRESS, (progress) => {
          if (disposed || !widget || !progress) return;
          const now = Date.now();
          const pending = scPendingResumeRef.current;
          if (pending) {
            if (pending.trackIndex > 0 && now - pending.startedAtMs < 4000) {
              return;
            }
            scPendingResumeRef.current = null;
          }
          const elapsedMs = now - scLastTickRef.current;
          if (elapsedMs < 1000) return;
          scLastTickRef.current = now;
          const secondsDelta = Math.min(5, Math.max(1, Math.round(elapsedMs / 1000)));
          const posSeconds = Math.max(0, (progress.currentPosition || 0) / 1000);
          try {
            widget.getDuration((durMs) => {
              if (disposed) return;
              const durSeconds = durMs > 0 ? durMs / 1000 : 0;
              void callbacksRef.current.onPlaybackTick({
                secondsDelta,
                trackIndex: scCurrentIndexRef.current,
                trackTimeSeconds: posSeconds,
                totalTracks: Math.max(1, scSoundCountRef.current),
                trackDurationSeconds: durSeconds,
              });
            });
          } catch {
            void callbacksRef.current.onPlaybackTick({
              secondsDelta,
              trackIndex: scCurrentIndexRef.current,
              trackTimeSeconds: posSeconds,
              totalTracks: Math.max(1, scSoundCountRef.current),
              trackDurationSeconds: 0,
            });
          }
        });

        widget.bind(eventsRef.FINISH, () => {
          if (disposed || !widget) return;
          const activeAlb = callbacksRef.current.currentAlbum;
          if (!activeAlb) return;

          const scheduleEnd = () => {
            if (endTimerRef.current) {
              clearTimeout(endTimerRef.current);
            }
            endTimerRef.current = setTimeout(() => {
              if (disposed) return;
              void callbacksRef.current.onAlbumEnded();
            }, 400);
          };

          if (!isSoundCloudSetUrl(activeAlb.soundcloudUrl)) {
            scheduleEnd();
            return;
          }

          try {
            widget.getCurrentSoundIndex((idx) => {
              if (disposed) return;
              if (typeof idx === "number" && idx >= 0) {
                scCurrentIndexRef.current = idx;
              }
              const count = scSoundCountRef.current;
              if (count > 0 && idx >= count - 1) {
                scheduleEnd();
              }
            });
          } catch {
            scheduleEnd();
          }
        });

        widget.bind(eventsRef.ERROR, () => {
          if (disposed) return;
          markReady();
          void callbacksRef.current.onPlayerError(
            "SoundCloud reported a playback or embed error for this release.",
          );
        });
      })
      .catch((err) => {
        if (!disposed) {
          if (readyWatchdog) {
            clearTimeout(readyWatchdog);
            readyWatchdog = null;
          }
          setLoadState({ key: effectiveSessionKey, status: "stuck" });
          void callbacksRef.current.onPlayerError(
            err instanceof Error
              ? err.message
              : "Failed to initialize SoundCloud player.",
          );
        }
      });

    return () => {
      disposed = true;
      if (readyWatchdog) {
        clearTimeout(readyWatchdog);
        readyWatchdog = null;
      }
      if (endTimerRef.current) {
        clearTimeout(endTimerRef.current);
        endTimerRef.current = null;
      }
      if (widget && eventsRef) {
        try {
          widget.unbind(eventsRef.READY);
          widget.unbind(eventsRef.PLAY);
          widget.unbind(eventsRef.PAUSE);
          widget.unbind(eventsRef.PLAY_PROGRESS);
          widget.unbind(eventsRef.FINISH);
          widget.unbind(eventsRef.ERROR);
        } catch {
          // ignore
        }
      }
      scWidgetRef.current = null;
      scSoundCountRef.current = 0;
      scCurrentIndexRef.current = 0;
      scPendingResumeRef.current = null;
      readyRef.current = false;
    };
  }, [effectiveSessionKey, isOnline, provider]);

  // Immediately skip if the user adds the currently playing playlist track to the global skip list
  useEffect(() => {
    if (!currentAlbum) {
      callbacksRef.current.onCurrentTrackChange?.(null);
      return;
    }
    if (!readyRef.current || !skippedMatcher.hasAny) return;
    const cb = callbacksRef.current;
    if (provider === "youtube" && playerRef.current) {
      checkAndSkipBlockedYouTubeTrack({
        player: playerRef.current,
        album: currentAlbum,
        matcher: skippedMatcher,
        sessionKeyVal: effectiveSessionKey,
        guardRef: lastSkippedGuardRef,
        onAlbumEnded: cb.onAlbumEnded,
        onCurrentTrackChange: cb.onCurrentTrackChange,
      });
    } else if (provider === "soundcloud" && scWidgetRef.current) {
      checkAndSkipBlockedSoundCloudTrack({
        widget: scWidgetRef.current,
        album: currentAlbum,
        matcher: skippedMatcher,
        sessionKeyVal: effectiveSessionKey,
        guardRef: lastSkippedGuardRef,
        getCurrentIndex: () => scCurrentIndexRef.current,
        getSoundCount: () => scSoundCountRef.current,
        clearPendingResume: () => {
          scPendingResumeRef.current = null;
        },
        onAlbumEnded: cb.onAlbumEnded,
        onCurrentTrackChange: cb.onCurrentTrackChange,
      });
    }
  }, [skippedMatcher, currentAlbum, provider, effectiveSessionKey]);

  // Poll playback time & track index while playing (YouTube only; SoundCloud pushes PLAY_PROGRESS)
  useEffect(() => {
    if (!isPlaying || !currentAlbum || provider !== "youtube") return;
    const timer = setInterval(() => {
      const player = playerRef.current;
      if (!player || !readyRef.current) return;
      try {
        if (player.getPlayerState() !== YTPlayerState.PLAYING) return;
        const cb = callbacksRef.current;
        if (
          checkAndSkipBlockedYouTubeTrack({
            player,
            album: cb.currentAlbum,
            matcher: cb.skippedMatcher,
            sessionKeyVal: effectiveSessionKey,
            guardRef: lastSkippedGuardRef,
            onAlbumEnded: cb.onAlbumEnded,
            onCurrentTrackChange: cb.onCurrentTrackChange,
          })
        ) {
          return;
        }
        const trackTime = player.getCurrentTime() || 0;
        const trackDur = player.getDuration() || 0;
        const pl = player.getPlaylist();
        const idx = pl ? Math.max(0, player.getPlaylistIndex()) : 0;
        const count = pl ? pl.length : 1;

        void cb.onPlaybackTick({
          secondsDelta: 1,
          trackIndex: idx,
          trackTimeSeconds: trackTime,
          totalTracks: count,
          trackDurationSeconds: trackDur,
        });
      } catch {
        // ignore transient iframe readiness exceptions
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [isPlaying, currentAlbum, provider, effectiveSessionKey]);

  if (!currentAlbum) {
    return null;
  }

  function handleSeekTo(targetSeconds: number) {
    if (!readyRef.current || !Number.isFinite(targetSeconds)) return;
    const clamped = Math.max(
      0,
      trackDurationSeconds > 0
        ? Math.min(trackDurationSeconds, targetSeconds)
        : targetSeconds,
    );
    if (provider === "soundcloud") {
      try {
        scWidgetRef.current?.seekTo(Math.floor(clamped * 1000));
      } catch {
        // ignore
      }
      return;
    }
    try {
      playerRef.current?.seekTo(clamped, true);
    } catch {
      // ignore
    }
  }

  function handleVolumeChange(nextVol: number) {
    const clamped = Math.max(0, Math.min(100, Math.round(nextVol)));
    setVolume(clamped);
    setMuted(clamped === 0);
    if (!readyRef.current) return;
    if (provider === "soundcloud") {
      try {
        scWidgetRef.current?.setVolume?.(clamped);
      } catch {
        // ignore
      }
      return;
    }
    try {
      const player = playerRef.current;
      if (!player) return;
      if (clamped === 0) {
        player.mute();
      } else {
        player.unMute();
        player.setVolume(clamped);
      }
    } catch {
      // ignore
    }
  }

  function handleToggleMute() {
    if (muted || volume === 0) {
      const restore = volume > 0 ? volume : 80;
      handleVolumeChange(restore);
    } else {
      setMuted(true);
      if (!readyRef.current) return;
      if (provider === "soundcloud") {
        try {
          scWidgetRef.current?.setVolume?.(0);
        } catch {
          // ignore
        }
      } else {
        try {
          playerRef.current?.mute();
        } catch {
          // ignore
        }
      }
    }
  }

  function handleTogglePlay() {
    if (!readyRef.current) return;
    if (provider === "soundcloud") {
      const widget = scWidgetRef.current;
      if (!widget) return;
      if (isPlaying) {
        widget.pause();
      } else {
        widget.play();
      }
      return;
    }
    const player = playerRef.current;
    if (!player) return;
    if (isPlaying) {
      player.pauseVideo();
    } else {
      player.playVideo();
    }
  }

  function handlePrevTrack() {
    if (!readyRef.current) return;
    if (provider === "soundcloud") {
      const widget = scWidgetRef.current;
      if (!widget) return;
      scPendingResumeRef.current = null;
      if (isSoundCloudSetUrl(currentAlbum?.soundcloudUrl)) {
        widget.prev();
      } else {
        widget.seekTo(0);
      }
      return;
    }
    const player = playerRef.current;
    if (!player) return;
    if (currentAlbum?.youtubePlaylistId) {
      if (skippedMatcher.hasAny) {
        try {
          const pl = player.getPlaylist();
          const idx = player.getPlaylistIndex();
          if (pl && pl.length > 0 && idx > 0) {
            const prevIdx = findPrevPlayableYouTubeIndex(
              pl,
              idx - 1,
              skippedMatcher,
            );
            if (prevIdx === "start") {
              player.seekTo(0, true);
              return;
            }
            player.playVideoAt(prevIdx);
            return;
          }
        } catch {
          // fall back to previousVideo()
        }
      }
      player.previousVideo();
    } else {
      player.seekTo(0, true);
    }
  }

  function handleNextTrack() {
    if (!readyRef.current) return;
    if (provider === "soundcloud") {
      const widget = scWidgetRef.current;
      if (!widget) return;
      scPendingResumeRef.current = null;
      if (isSoundCloudSetUrl(currentAlbum?.soundcloudUrl)) {
        widget.next();
      }
      return;
    }
    const player = playerRef.current;
    if (!player) return;
    if (currentAlbum?.youtubePlaylistId) {
      if (skippedMatcher.hasAny) {
        try {
          const pl = player.getPlaylist();
          const idx = player.getPlaylistIndex();
          if (pl && pl.length > 0 && idx >= 0) {
            const nextIdx = findNextPlayableYouTubeIndex(
              pl,
              idx + 1,
              skippedMatcher,
            );
            if (nextIdx === "end") {
              player.stopVideo();
              void onAlbumEnded();
              return;
            }
            player.playVideoAt(nextIdx);
            return;
          }
        } catch {
          // fall back to nextVideo()
        }
      }
      player.nextVideo();
    }
  }

  const canNextTrack =
    provider === "youtube"
      ? Boolean(currentAlbum.youtubePlaylistId)
      : provider === "soundcloud"
        ? isSoundCloudSetUrl(currentAlbum.soundcloudUrl)
        : false;
  const providerLabel = provider === "soundcloud" ? "SoundCloud" : "YouTube";
  const scEmbedUrl =
    provider === "soundcloud" && currentAlbum.soundcloudUrl
      ? buildSoundCloudEmbedUrl(currentAlbum.soundcloudUrl, { autoPlay: true })
      : "";

  const queuePosition = rotationQueue.indexOf(currentAlbum.id);
  const safeSourceUrl = sanitizeHttpUrl(currentAlbum.sourceUrl);
  const extraExternalLinks = EXTERNAL_PLATFORM_KEYS.flatMap((key) => {
    const raw = currentAlbum.externalLinks?.[key];
    const safe = sanitizeHttpUrl(raw);
    if (!safe || safe === safeSourceUrl) return [];
    return [{ key, url: safe, label: EXTERNAL_PLATFORM_META[key].short }];
  });

  const liveTrackTitle =
    liveTrackInfo.sessionKey === effectiveSessionKey &&
    liveTrackInfo.title &&
    liveTrackInfo.title.toLowerCase() !== currentAlbum.title.toLowerCase()
      ? liveTrackInfo.title
      : null;

  const isFirefoxBrowser =
    typeof navigator !== "undefined" &&
    /firefox/i.test(navigator.userAgent);
  const stallHintCopy = isFirefoxBrowser
    ? "Firefox Enhanced Tracking Protection or a browser extension can stall embeds."
    : "Browser tracking protection, an extension, or network congestion can stall embeds.";

  const effectiveStatus: "stalled" | "loading" | "playing" | "paused" =
    activeStalledState || playerError || playerStatus === "stuck"
      ? "stalled"
      : playerStatus === "loading"
        ? "loading"
        : isPlaying
          ? "playing"
          : "paused";

  const scopeBadgeLabel =
    rotationScopeLabel ||
    sessionBlock?.poolLabel ||
    activePlaylist?.name ||
    null;

  const progressPct =
    trackDurationSeconds > 0
      ? Math.max(
          0,
          Math.min(100, (currentTimeSeconds / trackDurationSeconds) * 100),
        )
      : 0;

  const controlsBar = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => onStepRotation("prev", false)}
          disabled={rotationQueue.length <= 1}
          title="Previous album in rotation"
          aria-label="Previous album in rotation"
          className="p-2 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-35"
        >
          <SkipBack size={14} />
        </button>

        <button
          type="button"
          onClick={handlePrevTrack}
          title="Previous track"
          aria-label="Previous track"
          className="p-2 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300"
        >
          <StepBack size={14} />
        </button>

        <button
          type="button"
          onClick={handleTogglePlay}
          title={effectiveStatus === "playing" ? "Pause" : "Play"}
          className="px-4 py-2 rounded bg-teal-700 hover:bg-teal-600 border border-teal-400 text-white font-semibold flex items-center gap-1.5 text-xs"
        >
          {effectiveStatus === "playing" ? (
            <Pause size={15} fill="currentColor" />
          ) : (
            <Play size={15} fill="currentColor" />
          )}
          <span>{effectiveStatus === "playing" ? "Pause" : "Play"}</span>
        </button>

        <button
          type="button"
          onClick={handleNextTrack}
          disabled={!canNextTrack}
          title="Next track"
          aria-label="Next track"
          className="p-2 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-35"
        >
          <StepForward size={14} />
        </button>

        <button
          type="button"
          onClick={() => onStepRotation("next", false)}
          disabled={rotationQueue.length <= 1}
          title="Next album in rotation"
          aria-label="Next album in rotation"
          className="p-2 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-35"
        >
          <SkipForward size={14} />
        </button>

        <button
          type="button"
          onClick={() => onStepRotation("next", true)}
          title="Mark album played & advance rotation"
          className="inline-flex items-center gap-1 px-2.5 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-teal-300"
        >
          <CheckCheck size={14} />
          <span className="hidden sm:inline">Played &amp; Next</span>
        </button>

        {/* Desktop-only Volume / Mute control (mobile OS controls hardware volume) */}
        <div className="hidden sm:flex items-center gap-1.5 ml-1 pl-2 border-l border-slate-800">
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={muted || volume === 0 ? "Unmute" : "Mute"}
            title={muted || volume === 0 ? "Unmute" : "Mute"}
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800"
          >
            {muted || volume === 0 ? (
              <VolumeX size={14} />
            ) : (
              <Volume2 size={14} />
            )}
          </button>
          <input
            id="player-volume-slider"
            name="playerVolume"
            type="range"
            min={0}
            max={100}
            value={muted ? 0 : volume}
            onChange={(e) => handleVolumeChange(Number(e.target.value))}
            aria-label="Player volume"
            className="w-16 accent-teal-500 cursor-pointer h-1.5"
          />
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setQueueOpen((v) => !v)}
          aria-expanded={queueOpen}
          title="Toggle rotation queue"
          className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded border text-xs font-semibold ${
            queueOpen
              ? "bg-teal-950 border-teal-500 text-teal-300"
              : "bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800"
          }`}
        >
          <ListOrdered size={14} />
          <span className="font-mono">Queue ({rotationQueue.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setExpandedVideo((v) => !v)}
          title={expandedVideo ? "Standard player size" : "Expand theater player"}
          className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded border text-xs font-semibold ${
            expandedVideo
              ? "bg-teal-950 border-teal-500 text-teal-300"
              : "bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
          }`}
        >
          {expandedVideo ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          <span className="hidden sm:inline">
            {expandedVideo ? "Standard" : "Theater"}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <>
    <section
      ref={dockSectionRef}
      aria-label="Playback Player"
      className="bg-slate-900/95 border-b-2 border-slate-700/90 font-sans shadow-xl"
    >
      {/* Error / Offline / Stuck API / Stalled Stream Banner */}
      {(playerError || !isOnline || playerStatus === "stuck" || activeStalledState) && (
        <div className="px-4 sm:px-6 py-2 bg-rose-950/80 border-b border-rose-800 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200">
          <span className="flex items-center gap-1.5 min-w-0">
            <AlertTriangle size={14} className="shrink-0" />
            <span className="truncate">
              {!isOnline
                ? `Offline — ${providerLabel} streaming requires a network connection.`
                : playerError
                  ? playerError
                  : activeStalledState
                    ? `YouTube is stuck ${activeStalledState === "buffering" ? "buffering" : "unstarted"} (using ${useNoCookie ? "youtube-nocookie.com" : "youtube.com"}). ${stallHintCopy}`
                    : `Auto-controls didn't connect to ${providerLabel}. ${stallHintCopy} You can still press Play inside the frame below.`}
            </span>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {isOnline &&
              provider === "youtube" &&
              (playerStatus === "stuck" || activeStalledState || playerError) && (
                <button
                  type="button"
                  onClick={() => {
                    void onPlayerError(null);
                    setUseNoCookie((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-600 text-amber-200 font-semibold text-[11px]"
                >
                  {useNoCookie ? "Try youtube.com" : "Try nocookie"}
                </button>
              )}
            {isOnline &&
              (playerStatus === "stuck" || activeStalledState || playerError) && (
                <button
                  type="button"
                  onClick={() => {
                    if (provider === "youtube" && !window.YT?.Player) {
                      resetYouTubeIframeApi();
                    } else if (provider === "soundcloud" && !window.SC?.Widget) {
                      resetSoundCloudWidgetApi();
                    }
                    void onPlayerError(null);
                    setRetryCount((c) => c + 1);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 border border-slate-600 text-teal-300 font-semibold text-[11px]"
                >
                  <RefreshCw size={11} />
                  Reload Player
                </button>
              )}
            {safeSourceUrl && (
              <a
                href={safeSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline shrink-0 text-white text-xs"
              >
                Open {providerLabel} <ExternalLink size={11} />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Prominent Top Playback Hero */}
      <div className="px-4 sm:px-6 py-4">
        <div
          className={
            expandedVideo
              ? "max-w-4xl mx-auto space-y-4"
              : "flex flex-col lg:flex-row lg:items-stretch gap-4 sm:gap-5"
          }
        >
          {/* Generous 16:9 YouTube / SoundCloud Player (tall enough so native volume & settings clear center pause button) */}
          <div
            className={
              expandedVideo
                ? "relative w-full aspect-video bg-black border-2 border-slate-700 rounded overflow-hidden shadow-2xl"
                : "relative w-full max-w-2xl lg:max-w-none lg:w-[420px] xl:w-[480px] aspect-video shrink-0 bg-black border-2 border-slate-700 rounded overflow-hidden shadow-lg"
            }
          >
            {provider === "soundcloud" && scEmbedUrl ? (
              <iframe
                ref={scIframeRef}
                key={effectiveSessionKey ?? "sc-player"}
                src={scEmbedUrl}
                allow="autoplay"
                title="SoundCloud Player"
                className="w-full h-full border-0"
              />
            ) : (
              <div key="yt-host" ref={hostRef} className="w-full h-full" />
            )}

            {isOnline && playerStatus === "loading" && !playerError && (
              <div className="pointer-events-none absolute top-2 right-2 flex items-center gap-1.5 px-2 py-1 rounded bg-slate-950/85 border border-slate-700/80 text-slate-300 font-mono text-[11px]">
                <RefreshCw size={11} className="animate-spin text-teal-400" />
                <span>Connecting…</span>
              </div>
            )}
          </div>

          {/* Metadata & Transport Controls */}
          <div className="min-w-0 flex-1 flex flex-col justify-between gap-3">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[11px] font-bold uppercase tracking-wider border ${
                      effectiveStatus === "stalled"
                        ? "bg-rose-950/80 border-rose-500/70 text-rose-200"
                        : effectiveStatus === "loading"
                          ? "bg-slate-950 border-slate-700 text-amber-300"
                          : effectiveStatus === "playing"
                            ? "bg-teal-950 border-teal-500/70 text-teal-300"
                            : "bg-slate-950 border-slate-700 text-slate-400"
                    }`}
                  >
                    {effectiveStatus === "stalled"
                      ? "Stalled"
                      : effectiveStatus === "loading"
                        ? "Connecting"
                        : effectiveStatus === "playing"
                          ? "Playing"
                          : "Paused"}
                  </span>
                  {scopeBadgeLabel && (
                    <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-[11px] text-teal-300 truncate max-w-64">
                      {scopeBadgeLabel}
                    </span>
                  )}
                  {wakeLockActive && (
                    <span
                      title="Screen Wake Lock is active while playing"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-950/50 border border-amber-700/50 text-[11px] text-amber-200 shrink-0"
                    >
                      <Sun size={11} />
                      Screen Awake
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {safeSourceUrl && (
                    <a
                      href={safeSourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-teal-300 shrink-0"
                    >
                      Open on {providerLabel} <ExternalLink size={11} />
                    </a>
                  )}
                  {extraExternalLinks.map((ext) => (
                    <a
                      key={ext.key}
                      href={ext.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-950 border border-slate-700 hover:border-teal-500/60 text-[11px] text-slate-300 hover:text-teal-200 shrink-0"
                    >
                      {ext.label} <ExternalLink size={10} />
                    </a>
                  ))}
                </div>
              </div>

              <div>
                <h2 className="font-bold text-lg sm:text-xl text-white leading-snug break-words">
                  {currentAlbum.title}
                </h2>
                <div className="text-sm text-slate-300 mt-0.5">
                  {currentAlbum.artist}
                  {currentAlbum.year ? (
                    <span className="font-mono text-xs text-slate-400">
                      {" "}
                      · {currentAlbum.year}
                    </span>
                  ) : null}
                </div>
              </div>

              {currentAlbum.notes && (
                <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">
                  {currentAlbum.notes}
                </p>
              )}

              {/* Live Track Info + Interactive Seek Progress Bar */}
              <div className="space-y-1.5 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-slate-400">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono tabular-nums shrink-0">
                      Track{" "}
                      <strong className="text-slate-100">
                        {currentTrackIndex + 1}
                      </strong>
                      {totalTracks > 0 ? ` / ${totalTracks}` : ""}
                    </span>
                    {liveTrackTitle && (
                      <span
                        className="text-slate-200 font-medium truncate"
                        title={liveTrackTitle}
                      >
                        · {liveTrackTitle}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                    <span>
                      {formatDuration(currentTimeSeconds)} /{" "}
                      {formatDuration(trackDurationSeconds)}
                    </span>
                    {rotationQueue.length > 0 && queuePosition >= 0 && (
                      <span className="text-teal-400">
                        Album {queuePosition + 1} of {rotationQueue.length}
                      </span>
                    )}
                  </div>
                </div>

                <input
                  id="player-seek-bar"
                  name="playerSeek"
                  type="range"
                  min={0}
                  max={Math.max(1, Math.floor(trackDurationSeconds))}
                  value={Math.min(
                    Math.max(0, Math.floor(currentTimeSeconds)),
                    Math.max(1, Math.floor(trackDurationSeconds)),
                  )}
                  disabled={trackDurationSeconds <= 0}
                  onChange={(e) => handleSeekTo(Number(e.target.value))}
                  aria-label="Seek track position"
                  className="w-full h-1.5 accent-teal-500 cursor-pointer disabled:opacity-40 disabled:cursor-default"
                />
              </div>
            </div>

            {controlsBar}
          </div>
        </div>
      </div>

      {/* Expandable Rotation Queue (opens directly below player, above playlist) */}
      {queueOpen && (
        <div className="border-t border-slate-800 bg-slate-950/95 max-h-72 overflow-y-auto px-4 sm:px-6 py-3">
          <div className="flex items-center justify-between mb-2 gap-2">
            <span className="text-[11px] font-bold uppercase tracking-widest text-teal-400">
              Rotation Queue ({displayQueue.length}{" "}
              {displayQueue.length === 1 ? "album" : "albums"})
              {activePlaylist ? ` · ${activePlaylist.name}` : ""}
              {sessionBlock?.phase === "active"
                ? ` · ${formatSessionDurationLabel(sessionBlock.targetMinutes)} session (~${formatDuration(sessionBlock.estimatedSeconds)})`
                : sessionBlock?.phase === "ended-shuffle"
                  ? ` · Shuffled after ${formatSessionDurationLabel(sessionBlock.targetMinutes)} session`
                  : ""}
            </span>
            <button
              type="button"
              onClick={() => setQueueOpen(false)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>
          {displayQueue.length > 1 && (
            <div className="mb-3 flex items-end gap-1 h-7 px-2 py-1 rounded bg-slate-900/90 border border-slate-800">
              <span className="text-[9px] uppercase tracking-wider text-slate-400 mr-1.5 self-center shrink-0">
                Energy Arc
              </span>
              <div className="flex-1 flex items-end gap-0.5 h-full min-w-0">
                {displayQueue.slice(0, 60).map((id, idx) => {
                  const alb = albumMap.get(id);
                  if (!alb) return null;
                  const level =
                    alb.energy ??
                    (alb.pace === "slow" ? 2 : alb.pace === "driving" ? 4 : 3);
                  const heightPct = Math.max(
                    20,
                    Math.min(100, Math.round((level / 5) * 100)),
                  );
                  const isActive = id === currentAlbum.id;
                  return (
                    <button
                      key={`spark-${id}-${idx}`}
                      type="button"
                      onClick={() => onSelectQueueAlbum(id)}
                      title={`${idx + 1}. ${alb.artist} — ${alb.title} (Energy ${level}/5)`}
                      aria-label={`Jump to ${alb.title}, energy ${level} of 5`}
                      className={`flex-1 max-w-3 min-w-[2px] rounded-t transition-colors ${
                        isActive
                          ? "bg-teal-400"
                          : "bg-slate-700 hover:bg-teal-600/80"
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  );
                })}
              </div>
            </div>
          )}

          {displayQueue.length === 0 ? (
            <div className="px-3 py-4 rounded border border-slate-800 bg-slate-900/60 text-xs text-slate-400 text-center">
              Queue is empty. Click <strong className="text-slate-200">Start Rotation</strong> on a playlist or <strong className="text-slate-200">Queue Next</strong> on any album.
            </div>
          ) : (
            <div className="space-y-1.5">
              {displayQueue.map((id, idx) => {
                const alb = albumMap.get(id);
                if (!alb) return null;
                const isActive = id === currentAlbum.id;
                const isDragging = activeDraggedQueueId === id;
                const canReorder = displayQueue.length > 1 && Boolean(onReorderQueue);
                return (
                  <div
                    key={id}
                    ref={(el) => {
                      if (el) {
                        queueRowRefs.current.set(id, el);
                      } else {
                        queueRowRefs.current.delete(id);
                      }
                    }}
                    className={`flex items-center gap-1.5 px-2 py-1.5 rounded border text-xs transition-colors ${
                      isDragging
                        ? "bg-teal-950/90 border-teal-400 ring-1 ring-teal-400/70 shadow-lg"
                        : isActive
                          ? "bg-teal-950/70 border-teal-500 text-teal-200"
                          : "bg-slate-900 border-slate-800 hover:border-slate-600 text-slate-300"
                    }`}
                  >
                    {canReorder && (
                      <button
                        type="button"
                        onPointerDown={(e) => startQueuePointerDrag(id, e)}
                        title="Drag to reorder in queue"
                        aria-label={`Drag ${alb.title} to reorder in queue`}
                        className="p-1 text-slate-500 hover:text-teal-300 touch-none cursor-grab active:cursor-grabbing shrink-0"
                      >
                        <GripVertical size={13} />
                      </button>
                    )}

                    <span className="text-[10px] text-slate-500 w-5 text-right shrink-0">
                      {idx + 1}.
                    </span>

                    <button
                      type="button"
                      onClick={() => onSelectQueueAlbum(id)}
                      className="flex-1 min-w-0 text-left truncate py-0.5 hover:text-white"
                      title={`Play ${alb.artist} — ${alb.title}`}
                    >
                      <span className="truncate">
                        {alb.artist} — {alb.title}
                      </span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {onMoveQueueAlbum && displayQueue.length > 1 && (
                        <div className="flex sm:hidden items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onMoveQueueAlbum(id, "up")}
                            title="Move up in queue"
                            aria-label={`Move ${alb.title} up in queue`}
                            className="p-1.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-30"
                          >
                            <ArrowUp size={12} />
                          </button>
                          <button
                            type="button"
                            disabled={idx === displayQueue.length - 1}
                            onClick={() => onMoveQueueAlbum(id, "down")}
                            title="Move down in queue"
                            aria-label={`Move ${alb.title} down in queue`}
                            className="p-1.5 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-30"
                          >
                            <ArrowDown size={12} />
                          </button>
                        </div>
                      )}

                      {onRemoveFromQueue && (
                        <button
                          type="button"
                          onClick={() => onRemoveFromQueue(id)}
                          title="Remove from queue"
                          aria-label={`Remove ${alb.title} from queue`}
                          className="p-1.5 rounded bg-slate-950/70 hover:bg-rose-950/70 border border-slate-800 hover:border-rose-500/60 text-slate-400 hover:text-rose-300 transition-colors"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>

    {/* Persistent Fixed Bottom Mini-Player (shown only when top PlayerDock scrolls out of view) */}
    {dockOffscreen && (
      <div
        role="region"
        aria-label="Mini Playback Bar"
        className="fixed inset-x-0 bottom-0 z-40 bg-slate-950/95 backdrop-blur border-t-2 border-teal-500/50 shadow-2xl font-sans pb-[env(safe-area-inset-bottom)]"
      >
        <div className="h-0.5 w-full bg-slate-800">
          <div
            className="h-full bg-teal-400 transition-[width] duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="px-3 sm:px-5 py-2 flex items-center justify-between gap-2 sm:gap-4">
          <button
            type="button"
            onClick={() => {
              dockSectionRef.current?.scrollIntoView({
                behavior: "smooth",
                block: "start",
              });
            }}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left group"
            title="Scroll back to full player"
          >
            <AlbumArtwork
              coverUrl={currentAlbum.coverUrl}
              title={currentAlbum.title}
              artist={currentAlbum.artist}
              size="thumb"
              className="w-10 h-10 rounded shrink-0"
            />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-semibold text-white truncate group-hover:text-teal-300 transition-colors">
                {liveTrackTitle ?? currentAlbum.title}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {currentAlbum.artist}
                {liveTrackTitle ? ` · ${currentAlbum.title}` : ""}
                <span className="hidden md:inline font-mono tabular-nums text-slate-500">
                  {" "}
                  · {formatDuration(currentTimeSeconds)} /{" "}
                  {formatDuration(trackDurationSeconds)}
                </span>
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handlePrevTrack}
              aria-label="Previous track"
              title="Previous track"
              className="min-w-9 min-h-9 inline-flex items-center justify-center rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300"
            >
              <StepBack size={15} />
            </button>
            <button
              type="button"
              onClick={handleTogglePlay}
              aria-label={effectiveStatus === "playing" ? "Pause" : "Play"}
              title={effectiveStatus === "playing" ? "Pause" : "Play"}
              className="min-w-10 min-h-10 inline-flex items-center justify-center rounded-full bg-teal-600 hover:bg-teal-500 text-white border border-teal-400 shadow"
            >
              {effectiveStatus === "playing" ? (
                <Pause size={16} fill="currentColor" />
              ) : (
                <Play size={16} fill="currentColor" className="ml-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={handleNextTrack}
              disabled={!canNextTrack}
              aria-label="Next track"
              title="Next track"
              className="min-w-9 min-h-9 inline-flex items-center justify-center rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-35"
            >
              <StepForward size={15} />
            </button>
            <button
              type="button"
              onClick={() => onStepRotation("next", false)}
              disabled={rotationQueue.length <= 1}
              aria-label="Next album in rotation"
              title="Next album in rotation"
              className="hidden sm:inline-flex min-w-9 min-h-9 items-center justify-center rounded bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 disabled:opacity-35"
            >
              <SkipForward size={15} />
            </button>
            <button
              type="button"
              onClick={() => {
                setQueueOpen(true);
                dockSectionRef.current?.scrollIntoView({
                  behavior: "smooth",
                  block: "start",
                });
              }}
              aria-label="Open player and queue"
              title="Jump to player & queue"
              className="min-w-9 min-h-9 inline-flex items-center justify-center gap-1 px-2 rounded bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-mono"
            >
              <ChevronUp size={14} className="text-teal-400" />
              <span className="hidden sm:inline">Player</span>
            </button>
          </div>
        </div>
      </div>
    )}
    </>
  );
}
