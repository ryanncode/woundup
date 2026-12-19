"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, Clock, History, Play, Trash2 } from "lucide-react";
import type {
  AlbumRecord,
  GenrePlaylist,
  PlaybackEvent,
} from "../types/schema";
import { formatDuration } from "./shared";

interface HistoryViewProps {
  history: PlaybackEvent[];
  albums: AlbumRecord[];
  playlists: GenrePlaylist[];
  onPlayAlbum: (albumId: string, playlistId?: string | null) => void;
  onClearHistory: () => Promise<void>;
}

export function HistoryView({
  history,
  albums,
  playlists,
  onPlayAlbum,
  onClearHistory,
}: HistoryViewProps) {
  const [confirmClear, setConfirmClear] = useState(false);
  const [nowMs] = useState(() => Date.now());

  const albumMap = useMemo(
    () => new Map(albums.map((a) => [a.id, a])),
    [albums],
  );
  const playlistMap = useMemo(
    () => new Map(playlists.map((p) => [p.id, p])),
    [playlists],
  );

  const summary = useMemo(() => {
    let completed = 0;
    let totalSeconds = 0;
    const uniqueAlbums = new Set<string>();
    const recent90dAlbums = new Set<string>();
    const ninetyDaysAgoMs = nowMs - 90 * 24 * 60 * 60 * 1000;
    for (const ev of history) {
      if (ev.completed) completed += 1;
      totalSeconds += ev.durationPlayedSeconds || 0;
      uniqueAlbums.add(ev.albumId);
      if (
        albumMap.has(ev.albumId) &&
        Date.parse(ev.startedAt) >= ninetyDaysAgoMs
      ) {
        recent90dAlbums.add(ev.albumId);
      }
    }
    const libraryCount = albums.length;
    const coverage90dPct =
      libraryCount > 0
        ? Math.min(100, Math.round((recent90dAlbums.size / libraryCount) * 100))
        : 0;
    const completionPct =
      history.length > 0 ? Math.round((completed / history.length) * 100) : 0;
    return {
      sessions: history.length,
      completed,
      totalSeconds,
      uniqueAlbums: uniqueAlbums.size,
      recent90dCount: recent90dAlbums.size,
      libraryCount,
      coverage90dPct,
      completionPct,
    };
  }, [history, albums, albumMap, nowMs]);

  return (
    <div className="space-y-5 font-mono">
      <div className="bg-slate-900/95 border border-slate-800 rounded p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-100 uppercase tracking-tight flex items-center gap-2">
            <History size={22} className="text-teal-400" />
            Playback History
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Local-only listening sessions used for Rediscover &amp; resume
            timestamps.
          </p>
        </div>

        {history.length > 0 && (
          <div>
            {confirmClear ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onClearHistory();
                    setConfirmClear(false);
                  }}
                  className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold uppercase"
                >
                  Confirm Clear
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-2.5 py-1.5 rounded bg-slate-800 text-slate-300 text-xs"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-slate-950 hover:bg-slate-800 border border-slate-700 text-xs text-slate-300 hover:text-rose-300"
              >
                <Trash2 size={13} />
                Clear History
              </button>
            )}
          </div>
        )}
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <div className="bg-slate-900/90 border border-slate-800 rounded p-4">
          <div className="text-[10px] text-slate-400 uppercase">Sessions</div>
          <div className="text-2xl font-black text-slate-100 mt-1">
            {summary.sessions}
          </div>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 rounded p-4">
          <div className="text-[10px] text-slate-400 uppercase">
            Completed Albums
          </div>
          <div className="text-2xl font-black text-teal-400 mt-1">
            {summary.completed}
          </div>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 rounded p-4">
          <div className="text-[10px] text-slate-400 uppercase">
            Unique Albums
          </div>
          <div className="text-2xl font-black text-slate-100 mt-1">
            {summary.uniqueAlbums}
          </div>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 rounded p-4">
          <div className="text-[10px] text-slate-400 uppercase">
            Listening Time
          </div>
          <div className="text-2xl font-black text-slate-100 mt-1">
            {formatDuration(summary.totalSeconds)}
          </div>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 rounded p-4">
          <div className="text-[10px] text-slate-400 uppercase">
            90d Coverage
          </div>
          <div className="text-2xl font-black text-teal-300 mt-1">
            {summary.coverage90dPct}%
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            {summary.recent90dCount} / {summary.libraryCount} albums
          </div>
        </div>
        <div className="bg-slate-900/90 border border-slate-800 rounded p-4">
          <div className="text-[10px] text-slate-400 uppercase">
            Completion Rate
          </div>
          <div className="text-2xl font-black text-slate-100 mt-1">
            {summary.completionPct}%
          </div>
        </div>
      </div>

      {/* History Rows */}
      {history.length === 0 ? (
        <div className="bg-slate-900/60 border border-dashed border-slate-800 rounded p-8 text-center text-xs text-slate-400">
          No playback sessions logged yet. Start playing any album or playlist
          rotation to track listening history locally.
        </div>
      ) : (
        <div className="bg-slate-900/90 border border-slate-800 rounded divide-y divide-slate-800/80">
          {history.map((ev) => {
            const album = albumMap.get(ev.albumId);
            const pl = ev.playlistId ? playlistMap.get(ev.playlistId) : null;
            const started = new Date(ev.startedAt).toLocaleString();
            return (
              <div
                key={ev.id}
                className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-800/40"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-slate-100 truncate">
                      {album ? `${album.artist} — ${album.title}` : ev.albumId}
                    </span>
                    {ev.completed ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-950 border border-teal-600/50 text-[10px] text-teal-300 uppercase">
                        <CheckCircle2 size={10} />
                        Completed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-[10px] text-slate-400 uppercase">
                        <Clock size={10} />
                        Partial
                        {ev.lastTrackIndex !== undefined &&
                          ` · Track ${ev.lastTrackIndex + 1}`}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3">
                    <span>{started}</span>
                    {pl && <span className="text-teal-400/90">in {pl.name}</span>}
                    <span>
                      Listened {formatDuration(ev.durationPlayedSeconds)}
                    </span>
                  </div>
                </div>

                {album && (
                  <button
                    type="button"
                    onClick={() => onPlayAlbum(album.id, ev.playlistId ?? null)}
                    className="self-start sm:self-center inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-slate-950 hover:bg-teal-700 border border-slate-700 hover:border-teal-400 text-xs text-slate-200 hover:text-white transition-colors shrink-0"
                  >
                    <Play size={12} fill="currentColor" />
                    Play
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
