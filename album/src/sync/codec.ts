import YAML from "yaml";
import { normalizeSkippedTrackUrls } from "../rotation/skipTracks";
import {
  AlbumRecord,
  GenrePlaylist,
  LIBRARY_SCHEMA_VERSION,
  LibraryDocument,
  PlaybackEvent,
  PlaylistArcRole,
  SavedTagQuery,
  normalizeStringList,
  normalizeTags,
  validateAndNormalizeLibrary,
} from "../types/schema";

export type LibraryFormat = "json" | "yaml";

export interface ParsedLibraryResult {
  document: LibraryDocument;
  warnings: string[];
  detectedFormat: LibraryFormat;
}

export interface MergeSummary {
  albumsAdded: number;
  albumsUpdated: number;
  playlistsAdded: number;
  playlistsUpdated: number;
  queriesAdded: number;
  historyAdded: number;
  warnings: string[];
}

function stripMarkdownCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = /^```(?:yaml|yml|json)?\s*\n([\s\S]*?)\n```$/i.exec(trimmed);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

function unionOptionalTags(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): string[] | undefined {
  const combined = normalizeTags([...(a ?? []), ...(b ?? [])]);
  return combined.length > 0 ? combined : undefined;
}

function unionOptionalStrings(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined,
): string[] | undefined {
  return normalizeStringList([...(a ?? []), ...(b ?? [])]);
}

function cleanUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function serializeAlbum(album: AlbumRecord): Record<string, unknown> {
  const { extra, ...rest } = album;
  return cleanUndefined({
    ...(extra ?? {}),
    ...rest,
  });
}

function serializePlaylist(playlist: GenrePlaylist): Record<string, unknown> {
  const { extra, ...rest } = playlist;
  return cleanUndefined({
    ...(extra ?? {}),
    ...rest,
  });
}

export function buildLibraryDocument(params: {
  albums: AlbumRecord[];
  playlists: GenrePlaylist[];
  savedQueries?: SavedTagQuery[];
  playbackHistory?: PlaybackEvent[];
  skippedTrackUrls?: string[];
  includeHistory?: boolean;
}): LibraryDocument {
  const skippedTrackUrls = normalizeSkippedTrackUrls(params.skippedTrackUrls);
  return {
    version: LIBRARY_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    albums: params.albums,
    playlists: params.playlists,
    ...(params.savedQueries && params.savedQueries.length > 0
      ? { savedQueries: params.savedQueries }
      : {}),
    ...(params.includeHistory &&
    params.playbackHistory &&
    params.playbackHistory.length > 0
      ? { playbackHistory: params.playbackHistory }
      : {}),
    ...(skippedTrackUrls.length > 0 ? { skippedTrackUrls } : {}),
  };
}

export function serializeLibrary(
  doc: LibraryDocument,
  format: LibraryFormat,
): string {
  const plainPayload: Record<string, unknown> = {
    version: doc.version,
    updatedAt: doc.updatedAt,
    albums: doc.albums.map(serializeAlbum),
    playlists: doc.playlists.map(serializePlaylist),
  };

  if (doc.savedQueries && doc.savedQueries.length > 0) {
    plainPayload.savedQueries = doc.savedQueries.map((q) => cleanUndefined({ ...q }));
  }
  if (doc.playbackHistory && doc.playbackHistory.length > 0) {
    plainPayload.playbackHistory = doc.playbackHistory.map((h) =>
      cleanUndefined({ ...h }),
    );
  }
  const normalizedSkipped = normalizeSkippedTrackUrls(doc.skippedTrackUrls);
  if (normalizedSkipped.length > 0) {
    plainPayload.skippedTrackUrls = normalizedSkipped;
  }

  if (format === "json") {
    return JSON.stringify(plainPayload, null, 2) + "\n";
  }

  return YAML.stringify(plainPayload, {
    lineWidth: 100,
  });
}

export function parseLibraryText(
  rawText: string,
  hint: LibraryFormat | "auto" = "auto",
): ParsedLibraryResult {
  const cleaned = stripMarkdownCodeFence(rawText);
  if (!cleaned) {
    throw new Error("Import input is empty.");
  }

  let detectedFormat: LibraryFormat;
  let parsed: unknown;

  if (hint === "json" || (hint === "auto" && (cleaned.startsWith("{") || cleaned.startsWith("[")))) {
    try {
      parsed = JSON.parse(cleaned);
      detectedFormat = "json";
    } catch (jsonErr) {
      if (hint === "json") {
        throw new Error(
          `Invalid JSON: ${jsonErr instanceof Error ? jsonErr.message : String(jsonErr)}`,
        );
      }
      parsed = YAML.parse(cleaned);
      detectedFormat = "yaml";
    }
  } else {
    parsed = YAML.parse(cleaned);
    detectedFormat = "yaml";
  }

  const { document, warnings } = validateAndNormalizeLibrary(parsed);
  if (document.skippedTrackUrls) {
    const normalized = normalizeSkippedTrackUrls(document.skippedTrackUrls);
    if (normalized.length < document.skippedTrackUrls.length) {
      warnings.push(
        `Ignored ${document.skippedTrackUrls.length - normalized.length} invalid or duplicate skippedTrackUrls entry(s).`,
      );
    }
    if (normalized.length > 0) {
      document.skippedTrackUrls = normalized;
    } else {
      delete document.skippedTrackUrls;
    }
  }
  return {
    document,
    warnings,
    detectedFormat,
  };
}

export type SinglePlaylistImportMode = "replace-playlist" | "merge-playlist";

/** Builds a standalone LibraryDocument containing only the given playlist and its albums in order. */
export function buildSinglePlaylistDocument(
  playlist: GenrePlaylist,
  allAlbums: readonly AlbumRecord[],
): LibraryDocument {
  const albumMap = new Map(allAlbums.map((a) => [a.id, a]));
  const seen = new Set<string>();
  const scopedAlbums: AlbumRecord[] = [];
  for (const id of playlist.albumIds) {
    if (seen.has(id)) continue;
    const alb = albumMap.get(id);
    if (!alb) continue;
    seen.add(id);
    scopedAlbums.push(alb);
  }
  return buildLibraryDocument({
    albums: scopedAlbums,
    playlists: [playlist],
  });
}

/** Parses pasted or uploaded YAML/JSON (stripping markdown fences) and enforces exactly one playlist. */
export function parseSinglePlaylistText(
  rawText: string,
  hint: LibraryFormat | "auto" = "auto",
): ParsedLibraryResult {
  const result = parseLibraryText(rawText, hint);
  if (result.document.playlists.length === 0) {
    throw new Error("No playlist found in imported YAML/JSON.");
  }
  if (result.document.playlists.length > 1) {
    throw new Error(
      `Expected a single playlist (found ${result.document.playlists.length}). Use Data, Sync, & Settings for full library imports.`,
    );
  }
  return result;
}

/**
 * Applies a single-playlist YAML/JSON import onto a target playlist without affecting other playlists
 * or unrelated catalog albums.
 */
export function applySinglePlaylistDocument(
  current: {
    albums: AlbumRecord[];
    playlists: GenrePlaylist[];
  },
  incoming: LibraryDocument,
  targetPlaylistId: string,
  mode: SinglePlaylistImportMode = "replace-playlist",
): {
  albums: AlbumRecord[];
  playlists: GenrePlaylist[];
  updatedPlaylist: GenrePlaylist;
  touchedAlbums: AlbumRecord[];
  summary: MergeSummary;
} {
  const existingTarget = current.playlists.find((p) => p.id === targetPlaylistId);
  if (!existingTarget) {
    throw new Error("Target playlist no longer exists.");
  }
  if (incoming.playlists.length !== 1) {
    throw new Error(
      `Expected a single playlist (found ${incoming.playlists.length}).`,
    );
  }

  const incomingPl = incoming.playlists[0];
  const now = new Date().toISOString();

  if (mode === "merge-playlist") {
    const rewrittenDoc: LibraryDocument = {
      ...incoming,
      playlists: [{ ...incomingPl, id: targetPlaylistId }],
    };
    const merged = mergeLibraries(
      {
        albums: current.albums,
        playlists: [existingTarget],
        savedQueries: [],
        history: [],
      },
      rewrittenDoc,
      "merge",
    );
    const updatedPlaylist =
      merged.playlists.find((p) => p.id === targetPlaylistId) ?? existingTarget;
    const incomingAlbumIds = new Set(incoming.albums.map((a) => a.id));
    const touchedAlbums = merged.albums.filter((a) => incomingAlbumIds.has(a.id));
    return {
      albums: merged.albums,
      playlists: current.playlists.map((p) =>
        p.id === targetPlaylistId ? updatedPlaylist : p,
      ),
      updatedPlaylist,
      touchedAlbums,
      summary: merged.summary,
    };
  }

  // replace-playlist: incoming playlist order, section assignments, removals, and metadata win
  const albumMap = new Map(current.albums.map((a) => [a.id, a]));
  const touchedAlbums: AlbumRecord[] = [];
  let albumsAdded = 0;
  let albumsUpdated = 0;

  for (const incAlbum of incoming.albums) {
    const existing = albumMap.get(incAlbum.id);
    if (!existing) {
      albumMap.set(incAlbum.id, incAlbum);
      touchedAlbums.push(incAlbum);
      albumsAdded += 1;
    } else {
      const sameSourceTarget =
        existing.youtubePlaylistId === incAlbum.youtubePlaylistId &&
        existing.youtubeVideoId === incAlbum.youtubeVideoId &&
        existing.soundcloudUrl === incAlbum.soundcloudUrl;
      const mergedAlbum: AlbumRecord = {
        ...existing,
        ...incAlbum,
        soundcloudUrl:
          incAlbum.soundcloudUrl !== undefined
            ? incAlbum.soundcloudUrl
            : existing.soundcloudUrl,
        externalLinks:
          incAlbum.externalLinks !== undefined
            ? incAlbum.externalLinks
            : existing.externalLinks,
        notes: incAlbum.notes !== undefined ? incAlbum.notes : existing.notes,
        year: incAlbum.year !== undefined ? incAlbum.year : existing.year,
        kind: incAlbum.kind !== undefined ? incAlbum.kind : existing.kind,
        energy:
          incAlbum.energy !== undefined ? incAlbum.energy : existing.energy,
        valence:
          incAlbum.valence !== undefined ? incAlbum.valence : existing.valence,
        pace: incAlbum.pace !== undefined ? incAlbum.pace : existing.pace,
        vocalStyle:
          incAlbum.vocalStyle !== undefined
            ? incAlbum.vocalStyle
            : existing.vocalStyle,
        label: incAlbum.label !== undefined ? incAlbum.label : existing.label,
        origin:
          incAlbum.origin !== undefined ? incAlbum.origin : existing.origin,
        producers:
          incAlbum.producers !== undefined
            ? incAlbum.producers
            : existing.producers,
        influences:
          incAlbum.influences !== undefined
            ? incAlbum.influences
            : existing.influences,
        moods: incAlbum.moods !== undefined ? incAlbum.moods : existing.moods,
        textures:
          incAlbum.textures !== undefined
            ? incAlbum.textures
            : existing.textures,
        themes:
          incAlbum.themes !== undefined ? incAlbum.themes : existing.themes,
        coverUrl:
          incAlbum.coverUrl !== undefined
            ? incAlbum.coverUrl
            : existing.coverUrl,
        sourceUrl:
          incAlbum.sourceUrl !== undefined
            ? incAlbum.sourceUrl
            : existing.sourceUrl,
        tags: incAlbum.tags,
        linkStatus: sameSourceTarget
          ? incAlbum.linkStatus === "unverified" &&
            existing.linkStatus !== "unlinked"
            ? existing.linkStatus
            : incAlbum.linkStatus
          : incAlbum.linkStatus,
        linkErrorCode: sameSourceTarget ? existing.linkErrorCode : undefined,
        addedAt: existing.addedAt,
        extra:
          existing.extra || incAlbum.extra
            ? { ...(existing.extra ?? {}), ...(incAlbum.extra ?? {}) }
            : undefined,
      };
      albumMap.set(incAlbum.id, mergedAlbum);
      touchedAlbums.push(mergedAlbum);
      albumsUpdated += 1;
    }
  }

  const nextAlbumIds = Array.from(
    new Set(incomingPl.albumIds.filter((id) => albumMap.has(id))),
  );
  const nextCursor =
    existingTarget.cursorAlbumId &&
    nextAlbumIds.includes(existingTarget.cursorAlbumId)
      ? existingTarget.cursorAlbumId
      : incomingPl.cursorAlbumId &&
          nextAlbumIds.includes(incomingPl.cursorAlbumId)
        ? incomingPl.cursorAlbumId
        : undefined;

  const updatedPlaylist: GenrePlaylist = {
    ...incomingPl,
    id: targetPlaylistId,
    albumIds: nextAlbumIds,
    cursorAlbumId: nextCursor,
    createdAt: existingTarget.createdAt,
    updatedAt: now,
  };

  return {
    albums: Array.from(albumMap.values()),
    playlists: current.playlists.map((p) =>
      p.id === targetPlaylistId ? updatedPlaylist : p,
    ),
    updatedPlaylist,
    touchedAlbums,
    summary: {
      albumsAdded,
      albumsUpdated,
      playlistsAdded: 0,
      playlistsUpdated: 1,
      queriesAdded: 0,
      historyAdded: 0,
      warnings: [],
    },
  };
}

export function mergeLibraries(
  current: {
    albums: AlbumRecord[];
    playlists: GenrePlaylist[];
    savedQueries: SavedTagQuery[];
    history: PlaybackEvent[];
  },
  incoming: LibraryDocument,
  mode: "merge" | "replace",
  options?: { includeIncomingHistory?: boolean },
): {
  albums: AlbumRecord[];
  playlists: GenrePlaylist[];
  savedQueries: SavedTagQuery[];
  history: PlaybackEvent[];
  summary: MergeSummary;
} {
  if (mode === "replace") {
    const nextHistory =
      options?.includeIncomingHistory && incoming.playbackHistory
        ? incoming.playbackHistory
        : current.history;
    return {
      albums: incoming.albums,
      playlists: incoming.playlists,
      savedQueries: incoming.savedQueries ?? [],
      history: nextHistory,
      summary: {
        albumsAdded: incoming.albums.length,
        albumsUpdated: 0,
        playlistsAdded: incoming.playlists.length,
        playlistsUpdated: 0,
        queriesAdded: incoming.savedQueries?.length ?? 0,
        historyAdded:
          options?.includeIncomingHistory && incoming.playbackHistory
            ? incoming.playbackHistory.length
            : 0,
        warnings: [],
      },
    };
  }

  const albumMap = new Map<string, AlbumRecord>();
  for (const album of current.albums) {
    albumMap.set(album.id, album);
  }

  let albumsAdded = 0;
  let albumsUpdated = 0;

  for (const incAlbum of incoming.albums) {
    const existing = albumMap.get(incAlbum.id);
    if (!existing) {
      albumMap.set(incAlbum.id, incAlbum);
      albumsAdded += 1;
    } else {
      albumMap.set(incAlbum.id, {
        ...existing,
        ...incAlbum,
        notes: incAlbum.notes ?? existing.notes,
        year: incAlbum.year ?? existing.year,
        kind: incAlbum.kind ?? existing.kind,
        energy: incAlbum.energy ?? existing.energy,
        valence: incAlbum.valence ?? existing.valence,
        pace: incAlbum.pace ?? existing.pace,
        vocalStyle: incAlbum.vocalStyle ?? existing.vocalStyle,
        label: incAlbum.label ?? existing.label,
        origin: incAlbum.origin ?? existing.origin,
        producers: unionOptionalStrings(existing.producers, incAlbum.producers),
        influences: unionOptionalStrings(
          existing.influences,
          incAlbum.influences,
        ),
        moods: unionOptionalTags(existing.moods, incAlbum.moods),
        textures: unionOptionalTags(existing.textures, incAlbum.textures),
        themes: unionOptionalTags(existing.themes, incAlbum.themes),
        coverUrl: incAlbum.coverUrl ?? existing.coverUrl,
        soundcloudUrl: incAlbum.soundcloudUrl ?? existing.soundcloudUrl,
        externalLinks:
          existing.externalLinks || incAlbum.externalLinks
            ? {
                ...(existing.externalLinks ?? {}),
                ...(incAlbum.externalLinks ?? {}),
              }
            : undefined,
        tags: normalizeTags([...existing.tags, ...incAlbum.tags]),
        addedAt: existing.addedAt,
        extra:
          existing.extra || incAlbum.extra
            ? { ...(existing.extra ?? {}), ...(incAlbum.extra ?? {}) }
            : undefined,
      });
      albumsUpdated += 1;
    }
  }

  const playlistById = new Map<string, GenrePlaylist>();
  const playlistIdByName = new Map<string, string>();
  for (const pl of current.playlists) {
    playlistById.set(pl.id, pl);
    playlistIdByName.set(pl.name.trim().toLowerCase(), pl.id);
  }

  let playlistsAdded = 0;
  let playlistsUpdated = 0;

  for (const incPl of incoming.playlists) {
    const matchedId =
      playlistById.has(incPl.id)
        ? incPl.id
        : playlistIdByName.get(incPl.name.trim().toLowerCase());

    if (!matchedId) {
      playlistById.set(incPl.id, incPl);
      playlistIdByName.set(incPl.name.trim().toLowerCase(), incPl.id);
      playlistsAdded += 1;
    } else {
      const existing = playlistById.get(matchedId)!;
      const mergedAlbumIds = [...existing.albumIds];
      const seen = new Set(mergedAlbumIds);
      for (const id of incPl.albumIds) {
        if (!seen.has(id)) {
          seen.add(id);
          mergedAlbumIds.push(id);
        }
      }
      const mergedLinks = [...(existing.referenceLinks ?? [])];
      const seenLinks = new Set(mergedLinks.map((l) => l.url));
      for (const link of incPl.referenceLinks ?? []) {
        if (!seenLinks.has(link.url)) {
          seenLinks.add(link.url);
          mergedLinks.push(link);
        }
      }

      let mergedSections: Record<string, string[]> | undefined;
      if (existing.albumSections || incPl.albumSections) {
        const out: Record<string, string[]> = {};
        for (const [albId, secs] of Object.entries(existing.albumSections ?? {})) {
          out[albId] = [...secs];
        }
        for (const [albId, secs] of Object.entries(incPl.albumSections ?? {})) {
          out[albId] = Array.from(new Set([...(out[albId] ?? []), ...secs]));
        }
        if (Object.keys(out).length > 0) mergedSections = out;
      }

      let mergedSectionOrder: string[] | undefined;
      if (existing.sectionOrder || incPl.sectionOrder) {
        const ordered = Array.from(
          new Set([
            ...(existing.sectionOrder ?? []),
            ...(incPl.sectionOrder ?? []),
          ]),
        )
          .map((s) => s.trim())
          .filter(Boolean);
        if (ordered.length > 0) mergedSectionOrder = ordered;
      }

      let mergedAxes: Record<string, string[]> | undefined;
      if (existing.albumAxes || incPl.albumAxes) {
        const out: Record<string, string[]> = {};
        for (const [albId, axes] of Object.entries(existing.albumAxes ?? {})) {
          out[albId] = [...axes];
        }
        for (const [albId, axes] of Object.entries(incPl.albumAxes ?? {})) {
          out[albId] = normalizeStringList([...(out[albId] ?? []), ...axes]) ?? [];
        }
        if (Object.keys(out).length > 0) mergedAxes = out;
      }

      const mergedRoles: Record<string, PlaylistArcRole> | undefined =
        existing.albumRoles || incPl.albumRoles
          ? { ...(existing.albumRoles ?? {}), ...(incPl.albumRoles ?? {}) }
          : undefined;

      playlistById.set(matchedId, {
        ...existing,
        ...incPl,
        id: existing.id,
        description: incPl.description || existing.description,
        tags: normalizeTags([...existing.tags, ...incPl.tags]),
        albumIds: mergedAlbumIds,
        albumTiers:
          existing.albumTiers || incPl.albumTiers
            ? { ...(existing.albumTiers ?? {}), ...(incPl.albumTiers ?? {}) }
            : undefined,
        albumSections: mergedSections,
        sectionOrder: mergedSectionOrder,
        albumRoles: mergedRoles,
        albumAxes: mergedAxes,
        timeSlot: incPl.timeSlot ?? existing.timeSlot,
        season: incPl.season ?? existing.season,
        referenceLinks: mergedLinks.length > 0 ? mergedLinks : undefined,
        createdAt: existing.createdAt,
        updatedAt: new Date().toISOString(),
        extra:
          existing.extra || incPl.extra
            ? { ...(existing.extra ?? {}), ...(incPl.extra ?? {}) }
            : undefined,
      });
      playlistsUpdated += 1;
    }
  }

  const queryMap = new Map<string, SavedTagQuery>();
  for (const q of current.savedQueries) queryMap.set(q.id, q);
  let queriesAdded = 0;
  for (const incQ of incoming.savedQueries ?? []) {
    if (!queryMap.has(incQ.id)) queriesAdded += 1;
    queryMap.set(incQ.id, incQ);
  }

  const historyMap = new Map<string, PlaybackEvent>();
  for (const ev of current.history) historyMap.set(ev.id, ev);
  let historyAdded = 0;
  if (options?.includeIncomingHistory && incoming.playbackHistory) {
    for (const ev of incoming.playbackHistory) {
      const existing = historyMap.get(ev.id);
      if (!existing) {
        historyAdded += 1;
        historyMap.set(ev.id, ev);
        continue;
      }
      // Prefer the more complete/longer session so syncing never regresses progress
      const incomingBetter =
        (ev.completed && !existing.completed) ||
        (ev.completed === existing.completed &&
          (ev.durationPlayedSeconds || 0) >
            (existing.durationPlayedSeconds || 0));
      if (incomingBetter) {
        historyMap.set(ev.id, ev);
      }
    }
  }

  return {
    albums: Array.from(albumMap.values()),
    playlists: Array.from(playlistById.values()),
    savedQueries: Array.from(queryMap.values()),
    history: Array.from(historyMap.values()).sort(
      (a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt),
    ),
    summary: {
      albumsAdded,
      albumsUpdated,
      playlistsAdded,
      playlistsUpdated,
      queriesAdded,
      historyAdded,
      warnings: [],
    },
  };
}
