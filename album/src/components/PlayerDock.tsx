"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  ListOrdered,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
} from "lucide-react";
import {
  isValidYouTubePlaylistId,
  isValidYouTubeVideoId,
  sanitizeHttpUrl,
  type AlbumRecord,
  type GenrePlaylist,
} from "../types/schema";
import {
  YTPlayerState,
  describeYouTubeError,
  loadYouTubeIframeApi,
  type YTPlayerInstance,
} from "../youtube/iframeApi";
import { formatDuration } from "./shared";

interface PlayerDockProps {
  currentAlbum: AlbumRecord | null;
  activePlaylist: GenrePlaylist | null;
  rotationQueue: string[];
  albums: AlbumRecord[];
  isPlaying: boolean;
  currentTrackIndex: number;
  totalTracks: number;
  currentTimeSeconds: number;
  trackDurationSeconds: number;
  resumeTrackIndex?: number;
  resumeTimeSeconds?: number;
  playerError: string | null;
  isOnline: boolean;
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
}

function loadAlbumSource(
  player: YTPlayerInstance,
  album: AlbumRecord,
  startTrackIndex = 0,
  startSeconds = 0,
): boolean {
  if (
    album.youtubePlaylistId &&
    isValidYouTubePlaylistId(album.youtubePlaylistId)
  ) {
    player.loadPlaylist({
      list: album.youtubePlaylistId.trim(),
      listType: "playlist",
      index: startTrackIndex,
      startSeconds: Math.floor(startSeconds),
    });
    return true;
  }
  if (album.youtubeVideoId && isValidYouTubeVideoId(album.youtubeVideoId)) {
    player.loadVideoById({
      videoId: album.youtubeVideoId.trim(),
      startSeconds: Math.floor(startSeconds),
    });
    return true;
  }
  return false;
}

export function PlayerDock({
  currentAlbum,
  activePlaylist,
  rotationQueue,
  albums,
  isPlaying,
  currentTrackIndex,
  totalTracks,
  currentTimeSeconds,
  trackDurationSeconds,
  resumeTrackIndex = 0,
  resumeTimeSeconds = 0,
  playerError,
  isOnline,
  onPlayStateChange,
  onPlaybackTick,
  onAlbumEnded,
  onPlayerError,
  onAlbumVerified,
  onStepRotation,
  onSelectQueueAlbum,
}: PlayerDockProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const loadedAlbumIdRef = useRef<string | null>(null);
  const verifiedRef = useRef<Set<string>>(new Set());
  const endTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const [expandedVideo, setExpandedVideo] = useState(false);

  // Latest state/callback refs for YT.Player event handlers
  const callbacksRef = useRef({
    currentAlbum,
    resumeTrackIndex,
    resumeTimeSeconds,
    onPlayStateChange,
    onPlaybackTick,
    onAlbumEnded,
    onPlayerError,
    onAlbumVerified,
  });

  useEffect(() => {
    callbacksRef.current = {
      currentAlbum,
      resumeTrackIndex,
      resumeTimeSeconds,
      onPlayStateChange,
      onPlaybackTick,
      onAlbumEnded,
      onPlayerError,
      onAlbumVerified,
    };
  });

  const albumMap = useMemo(
    () => new Map(albums.map((a) => [a.id, a])),
    [albums],
  );

  // Mount YouTube IFrame Player lazily on first album load
  useEffect(() => {
    if (!currentAlbum || !isOnline) return;
    if (playerRef.current || !hostRef.current) return;

    let cancelled = false;
    const targetAlbum = currentAlbum;

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !hostRef.current || playerRef.current) return;

        const el = document.createElement("div");
        el.className = "w-full h-full";
        hostRef.current.innerHTML = "";
        hostRef.current.appendChild(el);

        const player = new YT.Player(el, {
          width: "100%",
          height: "100%",
          playerVars: {
            autoplay: 1,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (ev) => {
              readyRef.current = true;
              const cb = callbacksRef.current;
              const albumToLoad = cb.currentAlbum ?? targetAlbum;
              loadedAlbumIdRef.current = albumToLoad.id;
              const started = loadAlbumSource(
                ev.target,
                albumToLoad,
                cb.resumeTrackIndex,
                cb.resumeTimeSeconds,
              );
              if (!started) {
                void cb.onPlayerError("Invalid YouTube playlist or video ID.", 2);
              }
            },
            onStateChange: (ev) => {
              const cb = callbacksRef.current;
              if (endTimerRef.current) {
                clearTimeout(endTimerRef.current);
                endTimerRef.current = null;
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
                    if (ev.target.getPlayerState() === YTPlayerState.ENDED) {
                      void callbacksRef.current.onAlbumEnded();
                    }
                  }, 400);
                }
              }
            },
            onError: (ev) => {
              const msg = describeYouTubeError(ev.data);
              void callbacksRef.current.onPlayerError(msg, ev.data);
            },
          },
        });

        playerRef.current = player;
      })
      .catch((err) => {
        if (!cancelled) {
          void callbacksRef.current.onPlayerError(
            err instanceof Error
              ? err.message
              : "Failed to initialize YouTube player.",
          );
        }
      });

    return () => {
      cancelled = true;
    };
  }, [currentAlbum, isOnline]);

  // Cleanup player only on unmount
  useEffect(() => {
    return () => {
      if (endTimerRef.current) clearTimeout(endTimerRef.current);
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
        readyRef.current = false;
      }
    };
  }, []);

  // Reset player instance refs when playback is cleared (e.g. current album deleted)
  useEffect(() => {
    if (currentAlbum) return;
    if (endTimerRef.current) {
      clearTimeout(endTimerRef.current);
      endTimerRef.current = null;
    }
    if (playerRef.current) {
      try {
        playerRef.current.destroy();
      } catch {
        // ignore
      }
      playerRef.current = null;
    }
    readyRef.current = false;
    loadedAlbumIdRef.current = null;
  }, [currentAlbum]);

  // Load new album into existing player when currentAlbumId changes
  useEffect(() => {
    if (!currentAlbum || !isOnline) return;
    if (!playerRef.current || !readyRef.current) return;
    if (loadedAlbumIdRef.current === currentAlbum.id) return;

    loadedAlbumIdRef.current = currentAlbum.id;
    const started = loadAlbumSource(
      playerRef.current,
      currentAlbum,
      resumeTrackIndex,
      resumeTimeSeconds,
    );
    if (!started) {
      void callbacksRef.current.onPlayerError(
        "Invalid YouTube playlist or video ID.",
        2,
      );
    }
  }, [currentAlbum, isOnline, resumeTrackIndex, resumeTimeSeconds]);

  // Poll playback time & track index while playing
  useEffect(() => {
    if (!isPlaying || !currentAlbum) return;
    const timer = setInterval(() => {
      const player = playerRef.current;
      if (!player || !readyRef.current) return;
      try {
        if (player.getPlayerState() !== YTPlayerState.PLAYING) return;
        const trackTime = player.getCurrentTime() || 0;
        const trackDur = player.getDuration() || 0;
        const pl = player.getPlaylist();
        const idx = pl ? Math.max(0, player.getPlaylistIndex()) : 0;
        const count = pl ? pl.length : 1;

        void callbacksRef.current.onPlaybackTick({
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
  }, [isPlaying, currentAlbum]);

  if (!currentAlbum) {
    return null;
  }

  function handleTogglePlay() {
    const player = playerRef.current;
    if (!player || !readyRef.current) return;
    if (isPlaying) {
      player.pauseVideo();
    } else {
      player.playVideo();
    }
  }

  function handlePrevTrack() {
    const player = playerRef.current;
    if (!player || !readyRef.current) return;
    if (currentAlbum?.youtubePlaylistId) {
      player.previousVideo();
    } else {
      player.seekTo(0, true);
    }
  }

  function handleNextTrack() {
    const player = playerRef.current;
    if (!player || !readyRef.current) return;
    if (currentAlbum?.youtubePlaylistId) {
      player.nextVideo();
    }
  }

  const queuePosition = rotationQueue.indexOf(currentAlbum.id);
  const safeSourceUrl = sanitizeHttpUrl(currentAlbum.sourceUrl);

  return (
    <div className="sticky bottom-0 z-30 bg-slate-900/95 backdrop-blur border-t-2 border-slate-700 font-mono shadow-2xl">
      {/* Expandable Rotation Queue */}
      {queueOpen && (
        <div className="border-b border-slate-800 bg-slate-950/95 max-h-56 overflow-y-auto px-4 py-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-widest text-teal-400">
              Rotation Queue ({rotationQueue.length} albums)
              {activePlaylist ? ` · ${activePlaylist.name}` : ""}
            </span>
            <button
              type="button"
              onClick={() => setQueueOpen(false)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5">
            {rotationQueue.map((id, idx) => {
              const alb = albumMap.get(id);
              if (!alb) return null;
              const isActive = id === currentAlbum.id;
              return (
                <button
                  key={`${id}-${idx}`}
                  type="button"
                  onClick={() => onSelectQueueAlbum(id)}
                  className={`flex items-center gap-2 px-2.5 py-1.5 rounded border text-left text-xs ${
                    isActive
                      ? "bg-teal-950/70 border-teal-500 text-teal-200"
                      : "bg-slate-900 border-slate-800 hover:border-slate-600 text-slate-300"
                  }`}
                >
                  <span className="text-[10px] text-slate-500 w-5">
                    {idx + 1}.
                  </span>
                  <span className="truncate flex-1">
                    {alb.artist} — {alb.title}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Error / Offline Banner */}
      {(playerError || !isOnline) && (
        <div className="px-4 py-1.5 bg-rose-950/80 border-b border-rose-800 flex items-center justify-between gap-2 text-[11px] text-rose-200">
          <span className="flex items-center gap-1.5 truncate">
            <AlertTriangle size={13} className="shrink-0" />
            {!isOnline
              ? "Offline — YouTube streaming requires network connection."
              : playerError}
          </span>
          {safeSourceUrl && (
            <a
              href={safeSourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline shrink-0 text-white"
            >
              Open YouTube <ExternalLink size={11} />
            </a>
          )}
        </div>
      )}

      {/* Main Dock Bar */}
      <div className="px-4 py-2.5 flex flex-col md:flex-row md:items-center gap-3">
        {/* Visible YouTube Iframe Container (compliant size >= 200px when expanded or compact viewport) */}
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div
            className={`shrink-0 bg-black border border-slate-700 rounded overflow-hidden transition-all ${
              expandedVideo
                ? "w-72 h-40 sm:w-80 sm:h-44"
                : "w-36 h-20 sm:w-44 sm:h-24"
            }`}
          >
            <div ref={hostRef} className="w-full h-full" />
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-white truncate">
                {currentAlbum.title}
              </span>
              {activePlaylist && (
                <span className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-[10px] text-teal-400 truncate max-w-44">
                  {activePlaylist.name}
                </span>
              )}
            </div>
            <div className="text-xs text-slate-400 truncate">
              {currentAlbum.artist}
              {currentAlbum.year ? ` · ${currentAlbum.year}` : ""}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
              <span>
                Track {currentTrackIndex + 1}
                {totalTracks > 0 ? ` / ${totalTracks}` : ""}
              </span>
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
        </div>

        {/* Transport & Rotation Controls */}
        <div className="flex flex-wrap items-center justify-between md:justify-end gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onStepRotation("prev", false)}
            disabled={rotationQueue.length <= 1}
            title="Previous album in rotation"
            className="p-2 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-35"
          >
            <SkipBack size={14} />
          </button>

          <button
            type="button"
            onClick={handlePrevTrack}
            title="Previous track"
            className="p-2 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300"
          >
            <StepBack size={14} />
          </button>

          <button
            type="button"
            onClick={handleTogglePlay}
            title={isPlaying ? "Pause" : "Play"}
            className="px-4 py-2 rounded bg-teal-600 hover:bg-teal-500 border border-teal-400 text-white font-bold flex items-center gap-1.5 text-xs"
          >
            {isPlaying ? (
              <Pause size={15} fill="currentColor" />
            ) : (
              <Play size={15} fill="currentColor" />
            )}
            <span className="hidden sm:inline">
              {isPlaying ? "Pause" : "Play"}
            </span>
          </button>

          <button
            type="button"
            onClick={handleNextTrack}
            disabled={!currentAlbum.youtubePlaylistId}
            title="Next track"
            className="p-2 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-35"
          >
            <StepForward size={14} />
          </button>

          <button
            type="button"
            onClick={() => onStepRotation("next", false)}
            disabled={rotationQueue.length <= 1}
            title="Next album in rotation"
            className="p-2 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-35"
          >
            <SkipForward size={14} />
          </button>

          <button
            type="button"
            onClick={() => onStepRotation("next", true)}
            title="Mark album played & advance rotation"
            className="inline-flex items-center gap-1 px-2.5 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-teal-300"
          >
            <CheckCheck size={13} />
            <span className="hidden lg:inline">Played &amp; Next</span>
          </button>

          <button
            type="button"
            onClick={() => setQueueOpen((v) => !v)}
            title="Toggle rotation queue"
            className={`p-2 rounded border ${
              queueOpen
                ? "bg-teal-950 border-teal-500 text-teal-300"
                : "bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800"
            }`}
          >
            <ListOrdered size={14} />
          </button>

          <button
            type="button"
            onClick={() => setExpandedVideo((v) => !v)}
            title={expandedVideo ? "Compact video" : "Expand video"}
            className="p-2 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-400 hover:text-white"
          >
            {expandedVideo ? (
              <ChevronDown size={14} />
            ) : (
              <ChevronUp size={14} />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
