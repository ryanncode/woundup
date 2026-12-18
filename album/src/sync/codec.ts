import YAML from "yaml";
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
  includeHistory?: boolean;
}): LibraryDocument {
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
  return {
    document,
    warnings,
    detectedFormat,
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
      if (!historyMap.has(ev.id)) historyAdded += 1;
      historyMap.set(ev.id, ev);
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
