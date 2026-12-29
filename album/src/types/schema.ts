export const LIBRARY_SCHEMA_VERSION = 1 as const;

export type RotationMode =
  | "sequential"
  | "shuffle"
  | "dusty-first"
  | "least-played"
  | "weighted-ab"
  | "energy-arc"
  | "energy-ramp"
  | "sonic-drift"
  | "chronological";

export type TempoPace = "slow" | "mid" | "driving";

export type VocalPresence = "instrumental" | "sparse" | "vocal";

export type PlaylistArcRole =
  | "opener"
  | "anchor"
  | "bridge"
  | "peak"
  | "contrast"
  | "closer";

export type RotationTier = "heavy" | "medium" | "deep";

export type AlbumKind = "album" | "mix" | "track";

export type AlbumLinkStatus = "ok" | "unverified" | "error" | "unlinked";

export type TimeSlot = "daybreak" | "midday" | "sundown" | "twilight";

export type SeasonSlot =
  | "clean-slate"
  | "thaw"
  | "open-road"
  | "haze"
  | "autumn"
  | "hearth";

export type ViewMode = "grid" | "list";

export interface ReferenceLink {
  label: string;
  url: string;
}

export type ExternalPlatformKey =
  | "spotify"
  | "appleMusic"
  | "bandcamp"
  | "soundcloud";

export type ExternalPlatformLinks = Partial<Record<ExternalPlatformKey, string>>;

export interface AlbumRecord {
  id: string;
  title: string;
  artist: string;
  year?: number;
  kind?: AlbumKind;
  youtubePlaylistId?: string;
  youtubeVideoId?: string;
  soundcloudUrl?: string;
  externalLinks?: ExternalPlatformLinks;
  sourceUrl?: string;
  coverUrl?: string;
  tags: string[];
  notes?: string;
  energy?: number;
  valence?: number;
  pace?: TempoPace;
  vocalStyle?: VocalPresence;
  label?: string;
  origin?: string;
  producers?: string[];
  influences?: string[];
  moods?: string[];
  textures?: string[];
  themes?: string[];
  trackCount?: number;
  durationSeconds?: number;
  linkStatus?: AlbumLinkStatus;
  linkErrorCode?: number;
  addedAt: string;
  /** Unknown keys from external YAML/JSON files are preserved across round-trips. */
  extra?: Record<string, unknown>;
}

export interface GenrePlaylist {
  id: string;
  name: string;
  description: string;
  tags: string[];
  rotationMode: RotationMode;
  albumIds: string[];
  albumTiers?: Record<string, RotationTier>;
  albumSections?: Record<string, string[]>;
  sectionOrder?: string[];
  albumRoles?: Record<string, PlaylistArcRole>;
  albumAxes?: Record<string, string[]>;
  timeSlot?: TimeSlot;
  season?: SeasonSlot;
  referenceLinks?: ReferenceLink[];
  cursorAlbumId?: string;
  createdAt: string;
  updatedAt: string;
  /** Unknown keys from external YAML/JSON files are preserved across round-trips. */
  extra?: Record<string, unknown>;
}

export interface SavedTagQuery {
  id: string;
  name: string;
  description?: string;
  includeAll: string[];
  includeAny: string[];
  exclude: string[];
  createdAt: string;
}

export interface PlaybackEvent {
  id: string;
  albumId: string;
  playlistId?: string;
  startedAt: string;
  endedAt?: string;
  durationPlayedSeconds: number;
  completed: boolean;
  lastTrackIndex?: number;
  lastTrackTimeSeconds?: number;
}

export interface AlbumSettings {
  dustyThresholdDays: number;
  includeHistoryInSyncFile: boolean;
  autoAdvanceOnAlbumEnd: boolean;
  autoSkipErrorAlbums: boolean;
  keepScreenAwake: boolean;
  sessionDurationMinutes: number | null;
  viewMode: ViewMode;
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  skippedTrackUrls: string[];
}

export const SESSION_DURATION_OPTIONS: ReadonlyArray<{
  minutes: number | null;
  label: string;
}> = [
  { minutes: 90, label: "1.5h" },
  { minutes: 180, label: "3h" },
  { minutes: 360, label: "6h" },
  { minutes: 540, label: "9h" },
  { minutes: 720, label: "12h" },
  { minutes: 1080, label: "18h" },
  { minutes: null, label: "Full" },
];

export const DEFAULT_ALBUM_SETTINGS: AlbumSettings = {
  dustyThresholdDays: 60,
  includeHistoryInSyncFile: false,
  autoAdvanceOnAlbumEnd: true,
  autoSkipErrorAlbums: false,
  keepScreenAwake: true,
  sessionDurationMinutes: 180,
  viewMode: "list",
  sidebarCollapsed: false,
  sidebarWidth: 288,
  skippedTrackUrls: [],
};

export interface LibraryDocument {
  version: typeof LIBRARY_SCHEMA_VERSION;
  updatedAt: string;
  albums: AlbumRecord[];
  playlists: GenrePlaylist[];
  savedQueries?: SavedTagQuery[];
  playbackHistory?: PlaybackEvent[];
  skippedTrackUrls?: string[];
}

export interface ValidationResult {
  document: LibraryDocument;
  warnings: string[];
}

const VALID_ROTATION_MODES: ReadonlySet<string> = new Set([
  "sequential",
  "shuffle",
  "dusty-first",
  "least-played",
  "weighted-ab",
  "energy-arc",
  "energy-ramp",
  "sonic-drift",
  "chronological",
]);

const VALID_PACES: ReadonlySet<string> = new Set(["slow", "mid", "driving"]);
const VALID_VOCAL_STYLES: ReadonlySet<string> = new Set([
  "instrumental",
  "sparse",
  "vocal",
]);
const VALID_ARC_ROLES: ReadonlySet<string> = new Set([
  "opener",
  "anchor",
  "bridge",
  "peak",
  "contrast",
  "closer",
]);

const VALID_TIERS: ReadonlySet<string> = new Set(["heavy", "medium", "deep"]);
const VALID_KINDS: ReadonlySet<string> = new Set(["album", "mix", "track"]);
const VALID_TIME_SLOTS: ReadonlySet<string> = new Set([
  "daybreak",
  "midday",
  "sundown",
  "twilight",
]);
const VALID_SEASONS: ReadonlySet<string> = new Set([
  "clean-slate",
  "thaw",
  "open-road",
  "haze",
  "autumn",
  "hearth",
]);

const LEGACY_SEASON_ALIASES: Readonly<Record<string, SeasonSlot>> = {
  "dark-academia": "autumn",
};

export function normalizeSeasonSlot(raw?: string | null): SeasonSlot | undefined {
  if (!raw) return undefined;
  const key = raw.trim().toLowerCase();
  if (VALID_SEASONS.has(key)) return key as SeasonSlot;
  return LEGACY_SEASON_ALIASES[key];
}

const VALID_LINK_STATUSES: ReadonlySet<string> = new Set([
  "ok",
  "unverified",
  "error",
  "unlinked",
]);

const ALBUM_KNOWN_KEYS = new Set([
  "id",
  "title",
  "artist",
  "year",
  "kind",
  "youtubePlaylistId",
  "youtubeVideoId",
  "soundcloudUrl",
  "externalLinks",
  "sourceUrl",
  "coverUrl",
  "tags",
  "notes",
  "energy",
  "valence",
  "pace",
  "vocalStyle",
  "label",
  "origin",
  "producers",
  "influences",
  "moods",
  "textures",
  "themes",
  "trackCount",
  "durationSeconds",
  "linkStatus",
  "linkErrorCode",
  "addedAt",
]);

const PLAYLIST_KNOWN_KEYS = new Set([
  "id",
  "name",
  "description",
  "tags",
  "rotationMode",
  "albumIds",
  "albumTiers",
  "albumSections",
  "sectionOrder",
  "albumRoles",
  "albumAxes",
  "timeSlot",
  "season",
  "referenceLinks",
  "cursorAlbumId",
  "createdAt",
  "updatedAt",
]);

const YOUTUBE_PLAYLIST_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

const TRUSTED_COVER_HOSTS = new Set([
  "img.youtube.com",
  "lh3.googleusercontent.com",
  "yt3.googleusercontent.com",
  "yt3.ggpht.com",
  "i1.sndcdn.com",
  "i2.sndcdn.com",
  "i3.sndcdn.com",
  "i4.sndcdn.com",
]);

const SOUNDCLOUD_RESERVED_SEGMENTS = new Set([
  "discover",
  "search",
  "stream",
  "feed",
  "you",
  "settings",
  "pages",
  "upload",
  "pro",
  "go",
  "charts",
  "tags",
  "notifications",
  "messages",
  "people",
]);

export const EXTERNAL_PLATFORM_KEYS: readonly ExternalPlatformKey[] = [
  "spotify",
  "appleMusic",
  "bandcamp",
  "soundcloud",
];

/** Normalizes and validates a SoundCloud track or set URL suitable for the embedded Widget API. */
export function sanitizeSoundCloudUrl(
  rawUrl?: string | null,
): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed || hasControlChars(trimmed)) return undefined;

  let url: URL;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    url = new URL(withScheme);
  } catch {
    return undefined;
  }

  if (
    (url.protocol !== "https:" && url.protocol !== "http:") ||
    url.username ||
    url.password
  ) {
    return undefined;
  }

  const host = url.hostname.toLowerCase().replace(/^(?:www|m)\./, "");
  if (host !== "soundcloud.com") return undefined;

  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2) return undefined;
  if (SOUNDCLOUD_RESERVED_SEGMENTS.has(parts[0].toLowerCase())) {
    return undefined;
  }
  if (parts[1].toLowerCase() === "sets" && parts.length < 3) {
    return undefined;
  }

  // Strip tracking query params; allow secret_token only for private links.
  const cleanPath = `/${parts.map((p) => encodeURIComponent(decodeURIComponent(p))).join("/")}`;
  const secretToken = url.searchParams.get("secret_token")?.trim();
  const safeQuery =
    secretToken && /^[A-Za-z0-9_-]{3,64}$/.test(secretToken)
      ? `?secret_token=${encodeURIComponent(secretToken)}`
      : "";
  return `https://soundcloud.com${cleanPath}${safeQuery}`;
}

export function isSoundCloudSetUrl(rawUrl?: string | null): boolean {
  const safe = sanitizeSoundCloudUrl(rawUrl);
  if (!safe) return false;
  try {
    const parts = new URL(safe).pathname.split("/").filter(Boolean);
    return parts.length >= 3 && parts[1].toLowerCase() === "sets";
  } catch {
    return false;
  }
}

export function normalizeExternalLinks(
  raw: unknown,
): ExternalPlatformLinks | undefined {
  if (!isPlainObject(raw)) return undefined;
  const out: ExternalPlatformLinks = {};
  let count = 0;
  for (const key of EXTERNAL_PLATFORM_KEYS) {
    const val = asOptionalString(raw[key]);
    if (!val) continue;
    const safe =
      key === "soundcloud"
        ? (sanitizeSoundCloudUrl(val) ?? sanitizeHttpUrl(val))
        : sanitizeHttpUrl(val);
    if (safe) {
      out[key] = safe;
      count += 1;
    }
  }
  return count > 0 ? out : undefined;
}

export function buildSoundCloudAlbumId(soundcloudUrl: string): string {
  const safe = sanitizeSoundCloudUrl(soundcloudUrl);
  if (!safe) return generateId("sc");
  try {
    const u = new URL(safe);
    const parts = u.pathname
      .split("/")
      .filter(Boolean)
      .map((p) => slugifyPart(decodeURIComponent(p)))
      .filter(Boolean);
    const slug = parts.join("--").slice(0, 110);
    return slug ? `sc:${slug}` : generateId("sc");
  } catch {
    return generateId("sc");
  }
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export function isValidYouTubePlaylistId(raw?: string | null): boolean {
  if (!raw) return false;
  return YOUTUBE_PLAYLIST_ID_RE.test(raw.trim());
}

export function isValidYouTubeVideoId(raw?: string | null): boolean {
  if (!raw) return false;
  return YOUTUBE_VIDEO_ID_RE.test(raw.trim());
}

/** Allows only http: or https: URLs without control chars (blocks javascript:, data:, file:, etc.). */
export function sanitizeHttpUrl(rawUrl?: string | null): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed || hasControlChars(trimmed)) return undefined;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return undefined;
    }
    return trimmed;
  } catch {
    return undefined;
  }
}

/** Allows only HTTPS thumbnail URLs on YouTube / Google artwork CDNs (blocks SSRF & tracking beacons). */
export function sanitizeCoverUrl(rawUrl?: string | null): string | undefined {
  if (!rawUrl) return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed || hasControlChars(trimmed)) return undefined;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:" || url.username || url.password) {
      return undefined;
    }
    const host = url.hostname.toLowerCase();
    const isYtImg = /^i\d*\.ytimg\.com$/.test(host);
    if (!isYtImg && !TRUSTED_COVER_HOSTS.has(host)) {
      return undefined;
    }
    return trimmed;
  } catch {
    return undefined;
  }
}

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-")
    .replace(/[^a-z0-9:/.-]/g, "")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function normalizeTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const normalized = normalizeTag(item);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  return out;
}

export function normalizeStringList(raw: unknown): string[] | undefined {
  const items = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[,;]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") continue;
    const cleaned = item.trim().replace(/\s+/g, " ");
    const key = cleaned.toLowerCase();
    if (cleaned && !seen.has(key)) {
      seen.add(key);
      out.push(cleaned);
    }
  }
  return out.length > 0 ? out : undefined;
}

export function normalizeScaleRating(raw: unknown): number | undefined {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    if (raw > 0 && raw < 1) {
      return Math.max(1, Math.min(5, Math.round(raw * 4 + 1)));
    }
    if (raw >= 1 && raw <= 5) {
      return Math.round(raw);
    }
    return undefined;
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase();
    const slashMatch = /^([1-5](?:\.\d+)?)\s*\/\s*5\b/.exec(trimmed);
    if (slashMatch) {
      return Math.max(1, Math.min(5, Math.round(Number(slashMatch[1]))));
    }
    const num = Number(trimmed);
    if (Number.isFinite(num) && num >= 1 && num <= 5) {
      return Math.round(num);
    }
  }
  return undefined;
}

function normalizeOptionalTagArray(raw: unknown): string[] | undefined {
  const arr = Array.isArray(raw)
    ? normalizeTags(raw)
    : typeof raw === "string"
      ? normalizeTags(raw.split(/[,;]+/))
      : [];
  return arr.length > 0 ? arr : undefined;
}

export function slugifyPart(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function buildPendingAlbumId(artist: string, title: string): string {
  const artistSlug = slugifyPart(artist) || "unknown-artist";
  const titleSlug = slugifyPart(title) || "untitled";
  return `pending:${artistSlug}--${titleSlug}`;
}

export function isAlbumPlayable(
  album: Pick<
    AlbumRecord,
    "youtubePlaylistId" | "youtubeVideoId" | "soundcloudUrl" | "linkStatus"
  >,
): boolean {
  return Boolean(
    (album.youtubePlaylistId || album.youtubeVideoId || album.soundcloudUrl) &&
      album.linkStatus !== "unlinked",
  );
}

export function generateId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

export function buildSourceUrl(ids: {
  youtubePlaylistId?: string;
  youtubeVideoId?: string;
  soundcloudUrl?: string;
}): string | undefined {
  if (ids.youtubePlaylistId) {
    return `https://music.youtube.com/playlist?list=${encodeURIComponent(ids.youtubePlaylistId)}`;
  }
  if (ids.youtubeVideoId) {
    return `https://www.youtube.com/watch?v=${encodeURIComponent(ids.youtubeVideoId)}`;
  }
  if (ids.soundcloudUrl) {
    return sanitizeSoundCloudUrl(ids.soundcloudUrl);
  }
  return undefined;
}

export function canonicalAlbumId(input: {
  id?: string;
  youtubePlaylistId?: string;
  youtubeVideoId?: string;
  soundcloudUrl?: string;
  artist?: string;
  title?: string;
}): string {
  if (input.id && input.id.trim()) return input.id.trim();
  if (input.youtubePlaylistId && input.youtubePlaylistId.trim()) {
    return `yt:${input.youtubePlaylistId.trim()}`;
  }
  if (input.youtubeVideoId && input.youtubeVideoId.trim()) {
    return `ytv:${input.youtubeVideoId.trim()}`;
  }
  if (input.soundcloudUrl && sanitizeSoundCloudUrl(input.soundcloudUrl)) {
    return buildSoundCloudAlbumId(input.soundcloudUrl);
  }
  if (input.title && input.title.trim()) {
    return buildPendingAlbumId(input.artist ?? "", input.title);
  }
  return generateId("alb");
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function asOptionalNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function extractExtraKeys(
  obj: Record<string, unknown>,
  known: Set<string>,
): Record<string, unknown> | undefined {
  const extra: Record<string, unknown> = {};
  let hasExtra = false;
  for (const [key, val] of Object.entries(obj)) {
    if (!known.has(key) && val !== undefined) {
      extra[key] = val;
      hasExtra = true;
    }
  }
  return hasExtra ? extra : undefined;
}

export function normalizeAlbumRecord(
  raw: unknown,
  fallbackNow = new Date().toISOString(),
): { album?: AlbumRecord; warning?: string } {
  if (!isPlainObject(raw)) {
    return { warning: "Skipped non-object album entry." };
  }

  const rawPlaylistId = asOptionalString(raw.youtubePlaylistId);
  const rawVideoId = asOptionalString(raw.youtubeVideoId);
  const youtubePlaylistId =
    rawPlaylistId && isValidYouTubePlaylistId(rawPlaylistId)
      ? rawPlaylistId
      : undefined;
  const youtubeVideoId =
    rawVideoId && isValidYouTubeVideoId(rawVideoId) ? rawVideoId : undefined;
  const title = asOptionalString(raw.title);
  const artist = asOptionalString(raw.artist) ?? "Unknown Artist";

  if (!title) {
    return { warning: "Skipped album entry missing required 'title'." };
  }

  const rawSoundCloudUrl = asOptionalString(raw.soundcloudUrl);
  const soundcloudUrl = rawSoundCloudUrl
    ? sanitizeSoundCloudUrl(rawSoundCloudUrl)
    : undefined;
  const externalLinks = normalizeExternalLinks(raw.externalLinks);

  const rawSourceUrl = asOptionalString(raw.sourceUrl);
  const safeSourceUrl = sanitizeHttpUrl(rawSourceUrl);
  const sourceUrl =
    safeSourceUrl ??
    buildSourceUrl({ youtubePlaylistId, youtubeVideoId, soundcloudUrl });

  const rawCoverUrl = asOptionalString(raw.coverUrl);
  const safeCoverUrl = sanitizeCoverUrl(rawCoverUrl);

  const warnings: string[] = [];
  if (rawPlaylistId && !youtubePlaylistId) {
    warnings.push(`Ignored invalid youtubePlaylistId on "${title}".`);
  }
  if (rawVideoId && !youtubeVideoId) {
    warnings.push(`Ignored invalid youtubeVideoId on "${title}".`);
  }
  if (rawSoundCloudUrl && !soundcloudUrl) {
    warnings.push(`Ignored invalid soundcloudUrl on "${title}".`);
  }
  if (rawSourceUrl && !safeSourceUrl) {
    warnings.push(`Removed unsafe sourceUrl on "${title}".`);
  }
  if (rawCoverUrl && !safeCoverUrl) {
    warnings.push(`Removed untrusted coverUrl on "${title}".`);
  }

  const hasPlayableSource = Boolean(
    youtubePlaylistId || youtubeVideoId || soundcloudUrl,
  );
  const rawLinkStatus = asOptionalString(raw.linkStatus);
  const linkStatus: AlbumLinkStatus = !hasPlayableSource
    ? "unlinked"
    : rawLinkStatus && VALID_LINK_STATUSES.has(rawLinkStatus)
      ? (rawLinkStatus as AlbumLinkStatus)
      : "unverified";

  const rawKind = asOptionalString(raw.kind);
  const kind: AlbumKind | undefined =
    rawKind && VALID_KINDS.has(rawKind) ? (rawKind as AlbumKind) : undefined;

  const rawPace = asOptionalString(raw.pace)?.toLowerCase();
  const pace: TempoPace | undefined =
    rawPace && VALID_PACES.has(rawPace) ? (rawPace as TempoPace) : undefined;

  const rawVocal = asOptionalString(raw.vocalStyle)?.toLowerCase();
  const vocalStyle: VocalPresence | undefined =
    rawVocal && VALID_VOCAL_STYLES.has(rawVocal)
      ? (rawVocal as VocalPresence)
      : undefined;

  const album: AlbumRecord = {
    id: canonicalAlbumId({
      id: asOptionalString(raw.id),
      youtubePlaylistId,
      youtubeVideoId,
      soundcloudUrl,
      artist,
      title,
    }),
    title,
    artist,
    year: asOptionalNumber(raw.year),
    kind,
    youtubePlaylistId,
    youtubeVideoId,
    soundcloudUrl,
    externalLinks,
    sourceUrl,
    coverUrl:
      safeCoverUrl ??
      (youtubeVideoId
        ? `https://i.ytimg.com/vi/${encodeURIComponent(youtubeVideoId)}/hqdefault.jpg`
        : undefined),
    tags: normalizeTags(raw.tags),
    notes: asOptionalString(raw.notes),
    energy: normalizeScaleRating(raw.energy),
    valence: normalizeScaleRating(raw.valence),
    pace,
    vocalStyle,
    label: asOptionalString(raw.label),
    origin: asOptionalString(raw.origin),
    producers: normalizeStringList(raw.producers),
    influences: normalizeStringList(raw.influences),
    moods: normalizeOptionalTagArray(raw.moods),
    textures: normalizeOptionalTagArray(raw.textures),
    themes: normalizeOptionalTagArray(raw.themes),
    trackCount: asOptionalNumber(raw.trackCount),
    durationSeconds: asOptionalNumber(raw.durationSeconds),
    linkStatus,
    linkErrorCode: asOptionalNumber(raw.linkErrorCode),
    addedAt: asOptionalString(raw.addedAt) ?? fallbackNow,
    extra: extractExtraKeys(raw, ALBUM_KNOWN_KEYS),
  };

  return {
    album,
    warning: warnings.length > 0 ? warnings.join(" ") : undefined,
  };
}

export function normalizePlaylistRecord(
  raw: unknown,
  knownAlbumIds: Set<string>,
  fallbackNow = new Date().toISOString(),
): { playlist?: GenrePlaylist; warning?: string } {
  if (!isPlainObject(raw)) {
    return { warning: "Skipped non-object playlist entry." };
  }

  const name = asOptionalString(raw.name);
  if (!name) {
    return { warning: "Skipped playlist entry missing required 'name'." };
  }

  const rawMode = asOptionalString(raw.rotationMode);
  const rotationMode: RotationMode =
    rawMode && VALID_ROTATION_MODES.has(rawMode)
      ? (rawMode as RotationMode)
      : "sequential";

  const rawAlbumIds = Array.isArray(raw.albumIds) ? raw.albumIds : [];
  const seen = new Set<string>();
  const albumIds: string[] = [];
  for (const id of rawAlbumIds) {
    if (typeof id !== "string") continue;
    const trimmed = id.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      albumIds.push(trimmed);
    }
  }

  const unknownRefs = albumIds.filter((id) => !knownAlbumIds.has(id));
  const warning =
    unknownRefs.length > 0
      ? `Playlist "${name}" references ${unknownRefs.length} missing album ID(s): ${unknownRefs.slice(0, 3).join(", ")}.`
      : undefined;

  let albumTiers: Record<string, RotationTier> | undefined;
  if (isPlainObject(raw.albumTiers)) {
    const cleaned: Record<string, RotationTier> = {};
    for (const [k, v] of Object.entries(raw.albumTiers)) {
      if (typeof v === "string" && VALID_TIERS.has(v) && seen.has(k)) {
        cleaned[k] = v as RotationTier;
      }
    }
    if (Object.keys(cleaned).length > 0) albumTiers = cleaned;
  }

  let albumSections: Record<string, string[]> | undefined;
  if (isPlainObject(raw.albumSections)) {
    const cleaned: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(raw.albumSections)) {
      if (!seen.has(k)) continue;
      const rawList = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
      const unique = Array.from(
        new Set(
          rawList
            .filter((s): s is string => typeof s === "string")
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      );
      if (unique.length > 0) cleaned[k] = unique;
    }
    if (Object.keys(cleaned).length > 0) albumSections = cleaned;
  }

  let sectionOrder: string[] | undefined;
  if (Array.isArray(raw.sectionOrder)) {
    const cleanedOrder = Array.from(
      new Set(
        raw.sectionOrder
          .filter((s): s is string => typeof s === "string")
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );
    if (cleanedOrder.length > 0) sectionOrder = cleanedOrder;
  }

  let albumRoles: Record<string, PlaylistArcRole> | undefined;
  if (isPlainObject(raw.albumRoles)) {
    const cleaned: Record<string, PlaylistArcRole> = {};
    for (const [k, v] of Object.entries(raw.albumRoles)) {
      if (typeof v === "string" && seen.has(k)) {
        const lower = v.trim().toLowerCase();
        if (VALID_ARC_ROLES.has(lower)) {
          cleaned[k] = lower as PlaylistArcRole;
        }
      }
    }
    if (Object.keys(cleaned).length > 0) albumRoles = cleaned;
  }

  let albumAxes: Record<string, string[]> | undefined;
  if (isPlainObject(raw.albumAxes)) {
    const cleaned: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(raw.albumAxes)) {
      if (!seen.has(k)) continue;
      const list = normalizeStringList(v);
      if (list && list.length > 0) cleaned[k] = list;
    }
    if (Object.keys(cleaned).length > 0) albumAxes = cleaned;
  }

  const rawTimeSlot = asOptionalString(raw.timeSlot);
  const timeSlot =
    rawTimeSlot && VALID_TIME_SLOTS.has(rawTimeSlot)
      ? (rawTimeSlot as TimeSlot)
      : undefined;

  const season = normalizeSeasonSlot(asOptionalString(raw.season));

  let referenceLinks: ReferenceLink[] | undefined;
  if (Array.isArray(raw.referenceLinks)) {
    const links: ReferenceLink[] = [];
    for (const item of raw.referenceLinks) {
      if (!isPlainObject(item)) continue;
      const safeUrl = sanitizeHttpUrl(asOptionalString(item.url));
      if (!safeUrl) continue;
      links.push({
        label: asOptionalString(item.label) ?? safeUrl,
        url: safeUrl,
      });
    }
    if (links.length > 0) referenceLinks = links;
  }

  const cursorAlbumId = asOptionalString(raw.cursorAlbumId);

  const playlist: GenrePlaylist = {
    id: asOptionalString(raw.id) ?? generateId("pl"),
    name,
    description: typeof raw.description === "string" ? raw.description : "",
    tags: normalizeTags(raw.tags),
    rotationMode,
    albumIds,
    albumTiers,
    albumSections,
    sectionOrder,
    albumRoles,
    albumAxes,
    timeSlot,
    season,
    referenceLinks,
    cursorAlbumId:
      cursorAlbumId && seen.has(cursorAlbumId) ? cursorAlbumId : undefined,
    createdAt: asOptionalString(raw.createdAt) ?? fallbackNow,
    updatedAt: asOptionalString(raw.updatedAt) ?? fallbackNow,
    extra: extractExtraKeys(raw, PLAYLIST_KNOWN_KEYS),
  };

  return { playlist, warning };
}

export function validateAndNormalizeLibrary(raw: unknown): ValidationResult {
  const warnings: string[] = [];
  const now = new Date().toISOString();

  if (!isPlainObject(raw)) {
    throw new Error("Library root must be a JSON/YAML object.");
  }

  const rawAlbums = Array.isArray(raw.albums) ? raw.albums : [];
  const albums: AlbumRecord[] = [];
  const seenAlbumIds = new Set<string>();

  for (const item of rawAlbums) {
    const { album, warning } = normalizeAlbumRecord(item, now);
    if (warning) warnings.push(warning);
    if (!album) continue;
    if (seenAlbumIds.has(album.id)) {
      warnings.push(`Duplicate album ID "${album.id}" merged with first entry.`);
      continue;
    }
    seenAlbumIds.add(album.id);
    albums.push(album);
  }

  const rawPlaylists = Array.isArray(raw.playlists) ? raw.playlists : [];
  const playlists: GenrePlaylist[] = [];
  const seenPlaylistIds = new Set<string>();

  for (const item of rawPlaylists) {
    const { playlist, warning } = normalizePlaylistRecord(
      item,
      seenAlbumIds,
      now,
    );
    if (warning) warnings.push(warning);
    if (!playlist) continue;
    if (seenPlaylistIds.has(playlist.id)) {
      warnings.push(`Duplicate playlist ID "${playlist.id}" ignored.`);
      continue;
    }
    seenPlaylistIds.add(playlist.id);
    playlists.push(playlist);
  }

  const savedQueries: SavedTagQuery[] = [];
  if (Array.isArray(raw.savedQueries)) {
    for (const item of raw.savedQueries) {
      if (!isPlainObject(item)) continue;
      const name = asOptionalString(item.name);
      if (!name) continue;
      savedQueries.push({
        id: asOptionalString(item.id) ?? generateId("qry"),
        name,
        description: asOptionalString(item.description),
        includeAll: normalizeTags(item.includeAll),
        includeAny: normalizeTags(item.includeAny),
        exclude: normalizeTags(item.exclude),
        createdAt: asOptionalString(item.createdAt) ?? now,
      });
    }
  }

  const playbackHistory: PlaybackEvent[] = [];
  if (Array.isArray(raw.playbackHistory)) {
    for (const item of raw.playbackHistory) {
      if (!isPlainObject(item)) continue;
      const albumId = asOptionalString(item.albumId);
      const startedAt = asOptionalString(item.startedAt);
      if (!albumId || !startedAt) continue;
      playbackHistory.push({
        id: asOptionalString(item.id) ?? generateId("hist"),
        albumId,
        playlistId: asOptionalString(item.playlistId),
        startedAt,
        endedAt: asOptionalString(item.endedAt),
        durationPlayedSeconds:
          asOptionalNumber(item.durationPlayedSeconds) ?? 0,
        completed: Boolean(item.completed),
        lastTrackIndex: asOptionalNumber(item.lastTrackIndex),
        lastTrackTimeSeconds: asOptionalNumber(item.lastTrackTimeSeconds),
      });
    }
  }

  const rawSkippedTrackUrls = Array.isArray(raw.skippedTrackUrls)
    ? Array.from(
        new Set(
          raw.skippedTrackUrls
            .filter((item): item is string => typeof item === "string")
            .map((item) => item.trim())
            .filter(Boolean),
        ),
      )
    : [];

  const document: LibraryDocument = {
    version: LIBRARY_SCHEMA_VERSION,
    updatedAt: asOptionalString(raw.updatedAt) ?? now,
    albums,
    playlists,
    ...(savedQueries.length > 0 ? { savedQueries } : {}),
    ...(playbackHistory.length > 0 ? { playbackHistory } : {}),
    ...(rawSkippedTrackUrls.length > 0
      ? { skippedTrackUrls: rawSkippedTrackUrls }
      : {}),
  };

  return { document, warnings };
}
