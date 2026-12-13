"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCheck,
  Disc3,
  ExternalLink,
  ListOrdered,
  Maximize2,
  Minimize2,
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
  selectedPlaylist?: GenrePlaylist | null;
  hasPlayableInContext?: boolean;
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
  onQuickStartContext?: () => void;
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
  selectedPlaylist,
  hasPlayableInContext = false,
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
  onQuickStartContext,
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
    if (!hasPlayableInContext) return null;
    return (
      <section
        aria-label="Playback Player"
        className="bg-slate-900/90 border-b border-slate-800 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 font-mono"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded bg-slate-950 border border-slate-800 flex items-center justify-center text-teal-400 shrink-0">
            <Disc3 size={18} />
          </div>
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              Player Ready
            </div>
            <div className="text-xs text-slate-300 truncate">
              {selectedPlaylist
                ? `Start "${selectedPlaylist.name}" or pick an album below.`
                : "Select any playable album below to begin."}
            </div>
          </div>
        </div>

        {onQuickStartContext && (
          <button
            type="button"
            onClick={onQuickStartContext}
            className="inline-flex items-center gap-2 px-4 py-2 rounded bg-teal-600 hover:bg-teal-500 border border-teal-400 text-white text-xs font-bold uppercase tracking-wider shrink-0"
          >
            <Play size={13} fill="currentColor" />
            {selectedPlaylist
              ? selectedPlaylist.cursorAlbumId
                ? "Resume Rotation"
                : "Start Rotation"
              : "Play Rotation"}
          </button>
        )}
      </section>
    );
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

  const controlsBar = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-1.5">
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
          <span>{isPlaying ? "Pause" : "Play"}</span>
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
          <span className="hidden sm:inline">Played &amp; Next</span>
        </button>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setQueueOpen((v) => !v)}
          title="Toggle rotation queue"
          className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded border text-[11px] font-bold uppercase ${
            queueOpen
              ? "bg-teal-950 border-teal-500 text-teal-300"
              : "bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800"
          }`}
        >
          <ListOrdered size={13} />
          <span>Queue ({rotationQueue.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setExpandedVideo((v) => !v)}
          title={expandedVideo ? "Standard player size" : "Expand theater player"}
          className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded border text-[11px] font-bold uppercase ${
            expandedVideo
              ? "bg-teal-950 border-teal-500 text-teal-300"
              : "bg-slate-950 border-slate-700 text-slate-300 hover:bg-slate-800 hover:text-white"
          }`}
        >
          {expandedVideo ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          <span className="hidden sm:inline">
            {expandedVideo ? "Compact" : "Theater"}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <section
      aria-label="Playback Player"
      className="bg-slate-900/95 border-b-2 border-slate-700/90 font-mono shadow-xl"
    >
      {/* Error / Offline Banner */}
      {(playerError || !isOnline) && (
        <div className="px-4 sm:px-6 py-2 bg-rose-950/80 border-b border-rose-800 flex items-center justify-between gap-2 text-[11px] text-rose-200">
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

      {/* Prominent Top Playback Hero */}
      <div className="px-4 sm:px-6 py-4">
        <div
          className={
            expandedVideo
              ? "max-w-4xl mx-auto space-y-4"
              : "flex flex-col lg:flex-row lg:items-stretch gap-4 sm:gap-5"
          }
        >
          {/* Generous 16:9 YouTube Player (tall enough so native volume & settings clear center pause button) */}
          <div
            className={
              expandedVideo
                ? "w-full aspect-video bg-black border-2 border-slate-700 rounded overflow-hidden shadow-2xl"
                : "w-full max-w-2xl lg:max-w-none lg:w-[460px] xl:w-[540px] aspect-video shrink-0 bg-black border-2 border-slate-700 rounded overflow-hidden shadow-lg"
            }
          >
            <div ref={hostRef} className="w-full h-full" />
          </div>

          {/* Metadata & Transport Controls */}
          <div className="min-w-0 flex-1 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider border ${
                      isPlaying
                        ? "bg-teal-950 border-teal-500/70 text-teal-300"
                        : "bg-slate-950 border-slate-700 text-slate-400"
                    }`}
                  >
                    {isPlaying ? "Playing" : "Paused"}
                  </span>
                  {activePlaylist && (
                    <span className="px-2 py-0.5 rounded bg-slate-950 border border-slate-700 text-[10px] text-teal-400 truncate max-w-56">
                      {activePlaylist.name}
                    </span>
                  )}
                </div>

                {safeSourceUrl && (
                  <a
                    href={safeSourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-teal-300 shrink-0"
                  >
                    Open on YouTube <ExternalLink size={11} />
                  </a>
                )}
              </div>

              <div>
                <h2 className="font-black text-lg sm:text-xl text-white leading-snug break-words">
                  {currentAlbum.title}
                </h2>
                <div className="text-sm text-slate-300 mt-0.5">
                  {currentAlbum.artist}
                  {currentAlbum.year ? ` · ${currentAlbum.year}` : ""}
                </div>
              </div>

              {currentAlbum.notes && (
                <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">
                  {currentAlbum.notes}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-400 pt-1">
                <span>
                  Track{" "}
                  <strong className="text-slate-200">
                    {currentTrackIndex + 1}
                  </strong>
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

            {controlsBar}
          </div>
        </div>
      </div>

      {/* Expandable Rotation Queue (opens directly below player, above playlist) */}
      {queueOpen && (
        <div className="border-t border-slate-800 bg-slate-950/95 max-h-56 overflow-y-auto px-4 sm:px-6 py-3">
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
    </section>
  );
}
