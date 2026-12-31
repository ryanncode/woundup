import YAML from "yaml";
import {
  normalizeArtistTitleKey,
  remapHistoryAlbumId,
  remapPlaylistAlbumId,
} from "../lib/libraryMutations";
import { normalizeSkippedTrackUrls } from "../rotation/skipTracks";
import {
  AlbumRecord,
  GenrePlaylist,
  LIBRARY_SCHEMA_VERSION,
  LibraryDocument,
  PlaybackEvent,
  PlaylistArcRole,
  SavedTagQuery,
  normalizeExternalLinks,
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

export type AlbumMergeStrategy = "merge" | "prefer-incoming";

/**
 * Canonical AlbumRecord merger used across full-library merge, single-playlist
 * YAML/JSON replace, and URL-linking ID upgrades so no metadata field drifts.
 */
export function mergeAlbumRecord(
  existing: AlbumRecord,
  incoming: AlbumRecord,
  strategy: AlbumMergeStrategy = "merge",
): AlbumRecord {
  const sameSourceTarget =
    existing.youtubePlaylistId === incoming.youtubePlaylistId &&
    existing.youtubeVideoId === incoming.youtubeVideoId &&
    existing.soundcloudUrl === incoming.soundcloudUrl;

  const nextLinkStatus = sameSourceTarget
    ? incoming.linkStatus === "unverified" &&
      existing.linkStatus !== "unlinked"
      ? existing.linkStatus
      : incoming.linkStatus
    : incoming.linkStatus;

  const nextLinkErrorCode = sameSourceTarget
    ? incoming.linkErrorCode ?? existing.linkErrorCode
    : incoming.linkErrorCode;

  const nextArtist =
    incoming.artist && incoming.artist !== "Unknown Artist"
      ? incoming.artist
      : existing.artist;

  const nextTitle = incoming.title || existing.title;

  const nextExternalLinks =
    strategy === "prefer-incoming"
      ? incoming.externalLinks !== undefined
        ? incoming.externalLinks
        : existing.externalLinks
      : existing.externalLinks || incoming.externalLinks
        ? normalizeExternalLinks({
            ...(existing.externalLinks ?? {}),
            ...(incoming.externalLinks ?? {}),
          })
        : undefined;

  const nextExtra =
    existing.extra || incoming.extra
      ? { ...(existing.extra ?? {}), ...(incoming.extra ?? {}) }
      : undefined;

  const prefer = <T,>(incVal: T | undefined, extVal: T | undefined): T | undefined =>
    incVal !== undefined ? incVal : extVal;

  if (strategy === "prefer-incoming") {
    return {
      ...existing,
      ...incoming,
      title: nextTitle,
      artist: nextArtist,
      year: prefer(incoming.year, existing.year),
      kind: prefer(incoming.kind, existing.kind),
      youtubePlaylistId: sameSourceTarget
        ? prefer(incoming.youtubePlaylistId, existing.youtubePlaylistId)
        : incoming.youtubePlaylistId,
      youtubeVideoId: sameSourceTarget
        ? prefer(incoming.youtubeVideoId, existing.youtubeVideoId)
        : incoming.youtubeVideoId,
      soundcloudUrl: sameSourceTarget
        ? prefer(incoming.soundcloudUrl, existing.soundcloudUrl)
        : incoming.soundcloudUrl,
      externalLinks: nextExternalLinks,
      sourceUrl: prefer(incoming.sourceUrl, existing.sourceUrl),
      coverUrl: prefer(incoming.coverUrl, existing.coverUrl),
      notes: prefer(incoming.notes, existing.notes),
      energy: prefer(incoming.energy, existing.energy),
      valence: prefer(incoming.valence, existing.valence),
      pace: prefer(incoming.pace, existing.pace),
      vocalStyle: prefer(incoming.vocalStyle, existing.vocalStyle),
      label: prefer(incoming.label, existing.label),
      origin: prefer(incoming.origin, existing.origin),
      producers: prefer(incoming.producers, existing.producers),
      influences: prefer(incoming.influences, existing.influences),
      moods: prefer(incoming.moods, existing.moods),
      textures: prefer(incoming.textures, existing.textures),
      themes: prefer(incoming.themes, existing.themes),
      trackCount: prefer(incoming.trackCount, existing.trackCount),
      durationSeconds: prefer(incoming.durationSeconds, existing.durationSeconds),
      tags: incoming.tags,
      linkStatus: nextLinkStatus,
      linkErrorCode: nextLinkErrorCode,
      addedAt: existing.addedAt,
      extra: nextExtra,
    };
  }

  return {
    ...existing,
    ...incoming,
    title: nextTitle,
    artist: nextArtist,
    year: prefer(incoming.year, existing.year),
    kind: prefer(incoming.kind, existing.kind),
    youtubePlaylistId: sameSourceTarget
      ? prefer(incoming.youtubePlaylistId, existing.youtubePlaylistId)
      : incoming.youtubePlaylistId,
    youtubeVideoId: sameSourceTarget
      ? prefer(incoming.youtubeVideoId, existing.youtubeVideoId)
      : incoming.youtubeVideoId,
    soundcloudUrl: sameSourceTarget
      ? prefer(incoming.soundcloudUrl, existing.soundcloudUrl)
      : incoming.soundcloudUrl,
    externalLinks: nextExternalLinks,
    sourceUrl: prefer(incoming.sourceUrl, existing.sourceUrl),
    coverUrl: prefer(incoming.coverUrl, existing.coverUrl),
    notes: prefer(incoming.notes, existing.notes),
    energy: prefer(incoming.energy, existing.energy),
    valence: prefer(incoming.valence, existing.valence),
    pace: prefer(incoming.pace, existing.pace),
    vocalStyle: prefer(incoming.vocalStyle, existing.vocalStyle),
    label: prefer(incoming.label, existing.label),
    origin: prefer(incoming.origin, existing.origin),
    producers: unionOptionalStrings(existing.producers, incoming.producers),
    influences: unionOptionalStrings(existing.influences, incoming.influences),
    moods: unionOptionalTags(existing.moods, incoming.moods),
    textures: unionOptionalTags(existing.textures, incoming.textures),
    themes: unionOptionalTags(existing.themes, incoming.themes),
    trackCount: prefer(incoming.trackCount, existing.trackCount),
    durationSeconds: prefer(incoming.durationSeconds, existing.durationSeconds),
    tags: normalizeTags([...existing.tags, ...incoming.tags]),
    linkStatus: nextLinkStatus,
    linkErrorCode: nextLinkErrorCode,
    addedAt: existing.addedAt,
    extra: nextExtra,
  };
}

/**
 * Builds an index of existing `pending:` albums keyed by normalized
 * `(artist, title)` excluding any `pending:` IDs explicitly retained in
 * `incomingAlbums` and skipping ambiguous collisions.
 */
function buildPendingUpgradeIndex(
  existingAlbums: readonly AlbumRecord[],
  incomingAlbums: readonly AlbumRecord[],
): Map<string, string> {
  const incomingIdSet = new Set(incomingAlbums.map((a) => a.id));
  const index = new Map<string, string>();
  const ambiguous = new Set<string>();

  for (const alb of existingAlbums) {
    if (!alb.id.startsWith("pending:") || incomingIdSet.has(alb.id)) continue;
    const key = normalizeArtistTitleKey(alb.artist, alb.title);
    if (!key) continue;
    if (ambiguous.has(key)) continue;
    if (index.has(key)) {
      index.delete(key);
      ambiguous.add(key);
      continue;
    }
    index.set(key, alb.id);
  }
  return index;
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
  touchedPlaylists: GenrePlaylist[];
  touchedAlbums: AlbumRecord[];
  remappedAlbumIds: Record<string, string>;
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
        playlists: current.playlists,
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
    const touchedPlaylists: GenrePlaylist[] = [updatedPlaylist];
    for (const pl of merged.playlists) {
      if (pl.id === targetPlaylistId) continue;
      const before = current.playlists.find((p) => p.id === pl.id);
      if (before && before !== pl) touchedPlaylists.push(pl);
    }
    return {
      albums: merged.albums,
      playlists: merged.playlists,
      updatedPlaylist,
      touchedPlaylists,
      touchedAlbums,
      remappedAlbumIds: merged.remappedAlbumIds,
      summary: merged.summary,
    };
  }

  // replace-playlist: incoming playlist order, section assignments, removals, and metadata win
  const albumMap = new Map(current.albums.map((a) => [a.id, a]));
  const pendingIndex = buildPendingUpgradeIndex(
    current.albums,
    incoming.albums,
  );
  const remappedAlbumIds: Record<string, string> = {};
  const touchedAlbums: AlbumRecord[] = [];
  let albumsAdded = 0;
  let albumsUpdated = 0;

  for (const incAlbum of incoming.albums) {
    const existing = albumMap.get(incAlbum.id);
    if (existing) {
      const mergedAlbum = mergeAlbumRecord(existing, incAlbum, "prefer-incoming");
      albumMap.set(incAlbum.id, mergedAlbum);
      touchedAlbums.push(mergedAlbum);
      albumsUpdated += 1;
      continue;
    }

    // Conservative pending: -> yt:/sc: upgrade match by normalized (artist, title)
    const upgradeKey = !incAlbum.id.startsWith("pending:")
      ? normalizeArtistTitleKey(incAlbum.artist, incAlbum.title)
      : null;
    const matchedPendingId = upgradeKey ? pendingIndex.get(upgradeKey) : undefined;
    const pendingExisting = matchedPendingId
      ? albumMap.get(matchedPendingId)
      : undefined;

    if (matchedPendingId && pendingExisting) {
      pendingIndex.delete(upgradeKey!);
      albumMap.delete(matchedPendingId);
      const upgraded = mergeAlbumRecord(
        pendingExisting,
        incAlbum,
        "prefer-incoming",
      );
      albumMap.set(incAlbum.id, upgraded);
      touchedAlbums.push(upgraded);
      remappedAlbumIds[matchedPendingId] = incAlbum.id;
      albumsUpdated += 1;
      continue;
    }

    albumMap.set(incAlbum.id, incAlbum);
    touchedAlbums.push(incAlbum);
    albumsAdded += 1;
  }

  const nextAlbumIds = Array.from(
    new Set(incomingPl.albumIds.filter((id) => albumMap.has(id))),
  );
  const remappedExistingCursor =
    existingTarget.cursorAlbumId && remappedAlbumIds[existingTarget.cursorAlbumId]
      ? remappedAlbumIds[existingTarget.cursorAlbumId]
      : existingTarget.cursorAlbumId;
  const nextCursor =
    remappedExistingCursor && nextAlbumIds.includes(remappedExistingCursor)
      ? remappedExistingCursor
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

  const remapEntries = Object.entries(remappedAlbumIds);
  const touchedPlaylists: GenrePlaylist[] = [updatedPlaylist];
  const nextPlaylists = current.playlists.map((p) => {
    if (p.id === targetPlaylistId) return updatedPlaylist;
    if (remapEntries.length === 0) return p;
    let cur = p;
    let changed = false;
    for (const [oldId, newId] of remapEntries) {
      const res = remapPlaylistAlbumId(cur, oldId, newId, now);
      if (res.changed) {
        cur = res.playlist;
        changed = true;
      }
    }
    if (changed) touchedPlaylists.push(cur);
    return cur;
  });

  return {
    albums: Array.from(albumMap.values()),
    playlists: nextPlaylists,
    updatedPlaylist,
    touchedPlaylists,
    touchedAlbums,
    remappedAlbumIds,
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
  remappedAlbumIds: Record<string, string>;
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
      remappedAlbumIds: {},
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

  const now = new Date().toISOString();
  const albumMap = new Map<string, AlbumRecord>();
  for (const album of current.albums) {
    albumMap.set(album.id, album);
  }

  const pendingIndex = buildPendingUpgradeIndex(
    current.albums,
    incoming.albums,
  );
  const remappedAlbumIds: Record<string, string> = {};

  let albumsAdded = 0;
  let albumsUpdated = 0;

  for (const incAlbum of incoming.albums) {
    const existing = albumMap.get(incAlbum.id);
    if (existing) {
      albumMap.set(incAlbum.id, mergeAlbumRecord(existing, incAlbum, "merge"));
      albumsUpdated += 1;
      continue;
    }

    const upgradeKey = !incAlbum.id.startsWith("pending:")
      ? normalizeArtistTitleKey(incAlbum.artist, incAlbum.title)
      : null;
    const matchedPendingId = upgradeKey ? pendingIndex.get(upgradeKey) : undefined;
    const pendingExisting = matchedPendingId
      ? albumMap.get(matchedPendingId)
      : undefined;

    if (matchedPendingId && pendingExisting) {
      pendingIndex.delete(upgradeKey!);
      albumMap.delete(matchedPendingId);
      albumMap.set(
        incAlbum.id,
        mergeAlbumRecord(pendingExisting, incAlbum, "merge"),
      );
      remappedAlbumIds[matchedPendingId] = incAlbum.id;
      albumsUpdated += 1;
      continue;
    }

    albumMap.set(incAlbum.id, incAlbum);
    albumsAdded += 1;
  }

  const remapEntries = Object.entries(remappedAlbumIds);
  const remappedCurrentPlaylists =
    remapEntries.length > 0
      ? current.playlists.map((pl) => {
          let cur = pl;
          for (const [oldId, newId] of remapEntries) {
            cur = remapPlaylistAlbumId(cur, oldId, newId, now).playlist;
          }
          return cur;
        })
      : current.playlists;

  const playlistById = new Map<string, GenrePlaylist>();
  const playlistIdByName = new Map<string, string>();
  for (const pl of remappedCurrentPlaylists) {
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

  let remappedCurrentHistory = current.history;
  for (const [oldId, newId] of remapEntries) {
    remappedCurrentHistory = remapHistoryAlbumId(
      remappedCurrentHistory,
      oldId,
      newId,
    ).history;
  }

  const historyMap = new Map<string, PlaybackEvent>();
  for (const ev of remappedCurrentHistory) historyMap.set(ev.id, ev);
  let historyAdded = 0;
  if (options?.includeIncomingHistory && incoming.playbackHistory) {
    for (const rawEv of incoming.playbackHistory) {
      const mappedAlbumId = remappedAlbumIds[rawEv.albumId] ?? rawEv.albumId;
      const ev =
        mappedAlbumId !== rawEv.albumId
          ? { ...rawEv, albumId: mappedAlbumId }
          : rawEv;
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
    remappedAlbumIds,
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
