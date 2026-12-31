import {
  AlbumKind,
  AlbumRecord,
  GenrePlaylist,
  PlaylistArcRole,
  ReferenceLink,
  RotationMode,
  SeasonSlot,
  TempoPace,
  TimeSlot,
  VocalPresence,
  buildPendingAlbumId,
  canonicalAlbumId,
  generateId,
  normalizeScaleRating,
  normalizeStringList,
  normalizeTag,
  normalizeTags,
  sanitizeHttpUrl,
  slugifyPart,
} from "../types/schema";
import { parseYouTubeInput, unwrapGoogleSearchUrl } from "../youtube/urlParser";

export type ExtractionConfidence = "high" | "medium" | "low";

export type MetadataSlotTransform =
  | "swap-artist-album"
  | "swap-album-year"
  | "swap-artist-year"
  | "rotate-forward"
  | "rotate-backward";

export interface ParsedMarkdownAlbumItem {
  tempId: string;
  title: string;
  artist: string;
  year?: number;
  /** Optional raw string backing the Year slot during manual edits / 3-slot rotations. */
  yearInput?: string;
  kind: AlbumKind;
  notes?: string;
  tags: string[];
  sections?: string[];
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
  arcRole?: PlaylistArcRole;
  axes?: string[];
  youtubePlaylistId?: string;
  youtubeVideoId?: string;
  sourceUrl?: string;
  confidence: ExtractionConfidence;
  selected: boolean;
  rawSource: string;
}

export interface ParsedMarkdownPlaylist {
  fileName: string;
  playlistName: string;
  description: string;
  tags: string[];
  timeSlot?: TimeSlot;
  season?: SeasonSlot;
  rotationMode: RotationMode;
  sectionOrder?: string[];
  items: ParsedMarkdownAlbumItem[];
  referenceLinks: ReferenceLink[];
  warnings: string[];
}

const ATTRIBUTE_PREFIX_RE =
  /^(?:the vibe|vibe|why it fits|why it works|why them|why|the sound|sound|the improv|the genius factor|sonic profile|sonic role|intersecting axes?|axes|pillars?|vocal twang[^:]*|guitar tone|key highlights|key track|key tracks|start with|start here|availability|companion releases|note on the sound|key album|genre|platforms?|notes?|description|label|record label|origin|scene|region|hometown|producers?|produced by|influences?|associated acts?|lineage|for fans of|energy|valence|pace|tempo|vocals?|vocal style|vocal presence|moods?|textures?|production|sonic texture|themes?|arc role|sequence role|playlist role)\s*:\s*(.*)$/i;

const URL_ATTRIBUTE_LABEL_RE =
  /^(?:youtube(?:\s+(?:link|url))?|active youtube link|listen|stream|link|url)\s*:?\s*$/i;

const NON_ALBUM_BULLET_PREFIX_RE =
  /^(?:key sub-?genres|dominant artists|notable era|the morning|the afternoon|the evening|the strategy|total count|weekday routine|weekend slow start|cooking\/active|eating\/reading|hosting\/social|rain or snow|the trinity|the legends|the archivists|the modern storytellers|the bard|the brits|total library|daily mix|result|the slot|the volume|the frequency|the math|vibe check|target number|how it manifests|the function|structural mechanic|production benchmark)\s*:/i;

const STRUCTURAL_HEADING_RE =
  /^(?:add|title|ranking|summary|summary table|reference list|youtube urls?|playlist analysis report|where to start\??|curated playlists|related genres|expanded playlist rotation strategy|summary of the expanded strategy|afternoon pacing guide)$/i;

const MIX_HINT_RE =
  /\b(?:dj mix|dj set|essential mix|boiler room|cercle|live set|full set|live @|live from|podcast|ra\.\d+|b2b|360°|tiny desk|mixtape)\b/i;

function stripMarkdownFormatting(text: string): string {
  return text
    .replace(/\*\*\*(.+?)\*\*\*/g, "$1")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/(^|\s)\*([^*]+?)\*(?=\s|$|[.,:;!?)])/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanPlaylistHeading(raw: string): string {
  return stripMarkdownFormatting(raw)
    .replace(/^#+\s*/, "")
    .replace(
      /\s*-\s*(?:Seasonal\s+)?Playlists?(?:\s+Making)?$/i,
      "",
    )
    .replace(/\s*-\s*Rave$/i, "")
    .replace(/\s+Playlist$/i, "")
    .trim();
}

function titleCaseFromFilename(fileName: string): string {
  const base = fileName
    .replace(/\.(?:playlist|playlists)\.md$/i, "")
    .replace(/\.md$/i, "");
  return base
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function detectTimeSlotAndSeason(
  fileName: string,
  playlistName: string,
): { timeSlot?: TimeSlot; season?: SeasonSlot } {
  const hay = `${fileName} ${playlistName}`.toLowerCase();

  let timeSlot: TimeSlot | undefined;
  if (/\b(?:daybreak|morning)\b/.test(hay)) timeSlot = "daybreak";
  else if (/\b(?:midday|afternoon|noon)\b/.test(hay)) timeSlot = "midday";
  else if (/\b(?:sundown|dinner|supper)\b/.test(hay)) timeSlot = "sundown";
  else if (/\b(?:twilight|midnight|wee-hours|late-night)\b/.test(hay))
    timeSlot = "twilight";

  let season: SeasonSlot | undefined;
  if (/\b(?:clean-slate|clean slate|winter)\b/.test(hay)) {
    season = "clean-slate";
  } else if (/\b(?:thaw|spring|easter)\b/.test(hay)) {
    season = "thaw";
  } else if (/\b(?:open-road|open road|summer)\b/.test(hay)) {
    season = "open-road";
  } else if (/\b(?:haze)\b/.test(hay)) {
    season = "haze";
  } else if (/\b(?:dark-academia|dark academia|thanksgiving|autumn|fall)\b/.test(hay)) {
    season = "autumn";
  } else if (/\b(?:holiday|hearth|christmas|new-year|new year)\b/.test(hay)) {
    season = "hearth";
  }

  return { timeSlot, season };
}

function extractSectionTags(heading: string): string[] {
  const cleaned = stripMarkdownFormatting(heading)
    .replace(/^(?:[IVX]+|\d+)\.\s*/i, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/["'“”]/g, "")
    .replace(/^(?:the)\s+/i, "")
    .trim();

  if (!cleaned || STRUCTURAL_HEADING_RE.test(cleaned)) return [];

  // Split by &, /, commas and keep concise phrase tags
  const parts = cleaned
    .split(/[&,/+]+/)
    .map((p) => p.replace(/\b(?:additions|vibe|selections|essentials|roots|bridges|classics|expansions|crossovers)\b/gi, "").trim())
    .map(normalizeTag)
    .filter((t) => t.length >= 2 && t.length <= 32);

  return normalizeTags(parts);
}

function extractYearFromText(text: string): {
  cleaned: string;
  year?: number;
} {
  let year: number | undefined;
  const cleaned = text
    .replace(/\(((?:19|20)\d{2})\)/g, (_, y) => {
      year = Number(y);
      return "";
    })
    .replace(/\s+/g, " ")
    .trim();
  return { cleaned, year };
}

function stripYouTubeNoise(text: string): string {
  return text
    .replace(/\s*[-–|]\s*YouTube$/i, "")
    .replace(/\((?:Full Album[^)]*|Official Audio[^)]*|Full CD[^)]*|Full Show[^)]*|Full Set[^)]*|Official Video[^)]*|HQ)\)/gi, "")
    .replace(/\|\s*Full Set\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitArtistAndTitle(rawTitleText: string): {
  artist: string;
  title: string;
  year?: number;
} {
  const rawTrimmed = rawTitleText.trim();

  // Pattern: ***Title*** — Artist or *Title* — Artist (title emphasized first; excludes **Artist** — Title)
  const italicTitleFirst =
    /^(?:\*\*\*([^*]+?)\*\*\*|\*([^*]+?)\*)\s*[–—-]\s*(.+)$/.exec(rawTrimmed);
  if (italicTitleFirst) {
    const rawTitle = italicTitleFirst[1] ?? italicTitleFirst[2];
    const rawArtist = italicTitleFirst[3];
    const t = extractYearFromText(stripYouTubeNoise(rawTitle));
    const a = extractYearFromText(stripMarkdownFormatting(rawArtist));
    return {
      title: t.cleaned,
      artist: a.cleaned || "Unknown Artist",
      year: t.year ?? a.year,
    };
  }

  const plain = stripYouTubeNoise(stripMarkdownFormatting(rawTrimmed));
  const { cleaned, year } = extractYearFromText(plain);

  // Pattern: "Title by Artist"
  const byMatch = /^(.+?)\s+by\s+(.+)$/i.exec(cleaned);
  if (byMatch && byMatch[1].length < 80 && byMatch[2].length < 80) {
    return {
      title: byMatch[1].trim(),
      artist: byMatch[2].trim(),
      year,
    };
  }

  // Pattern: "Artist - Title" / "Artist – Title" / "Artist — Title"
  const dashMatch = /^(.+?)\s+[–—-]\s+(.+)$/.exec(cleaned);
  if (dashMatch) {
    return {
      artist: dashMatch[1].trim(),
      title: dashMatch[2].trim(),
      year,
    };
  }

  // Pattern: "Artist: Title"
  const colonMatch = /^([^:]{2,50}):\s+(.+)$/.exec(cleaned);
  if (colonMatch) {
    return {
      artist: colonMatch[1].trim(),
      title: colonMatch[2].trim(),
      year,
    };
  }

  // Live performance title without dash, e.g. "Sierra Ferrell Live @The Detour"
  const liveAtMatch = /^([A-Z][\w\s.'&-]{1,40}?)\s+(Live\s+@.+|at\s+.+)$/.exec(
    cleaned,
  );
  if (liveAtMatch) {
    return {
      artist: liveAtMatch[1].trim(),
      title: liveAtMatch[2].trim(),
      year,
    };
  }

  return {
    artist: "Unknown Artist",
    title: cleaned,
    year,
  };
}

interface ExtractedUrl {
  rawUrl: string;
  unwrappedUrl: string;
  label?: string;
}

function extractUrlsFromLine(line: string): ExtractedUrl[] {
  const results: ExtractedUrl[] = [];
  const coveredRanges: Array<[number, number]> = [];

  const mdLinkRe = /\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = mdLinkRe.exec(line)) !== null) {
    coveredRanges.push([m.index, m.index + m[0].length]);
    results.push({
      rawUrl: m[2],
      unwrappedUrl: unwrapGoogleSearchUrl(m[2]),
      label: m[1].trim() || undefined,
    });
  }

  const bareUrlRe = /https?:\/\/[^\s)>]+/g;
  while ((m = bareUrlRe.exec(line)) !== null) {
    const insideMd = coveredRanges.some(
      ([s, e]) => m!.index >= s && m!.index < e,
    );
    if (insideMd) continue;
    results.push({
      rawUrl: m[0],
      unwrappedUrl: unwrapGoogleSearchUrl(m[0]),
    });
  }

  return results;
}

function isOnlyUrlLine(line: string): boolean {
  const trimmed = line.replace(/^[-*]\s+/, "").trim();
  if (/^https?:\/\/\S+$/.test(trimmed)) return true;
  if (/^\[[^\]]*\]\(https?:\/\/[^)]+\)$/.test(trimmed)) return true;
  return false;
}

function inferKind(
  title: string,
  sectionHeading: string,
  isNumberedSongList: boolean,
  hasAlbumSignals = false,
): AlbumKind {
  if (MIX_HINT_RE.test(`${title} ${sectionHeading}`)) return "mix";
  if (isNumberedSongList && !hasAlbumSignals) return "track";
  return "album";
}

function hasAlbumMetadataSignals(
  headCandidate: string,
  sectionHeading: string,
  year?: number,
): boolean {
  if (year !== undefined) return true;
  if (/\*[^*]+\*/.test(headCandidate)) return true;
  if (/\b(?:album|albums|anthology|discography|lp|ep)\b/i.test(headCandidate)) {
    return true;
  }
  if (/\b(?:stage|album|albums|pillars?|intersections?)\b/i.test(sectionHeading)) {
    return true;
  }
  return false;
}

function extractBoldBulletParts(body: string): {
  headCandidate: string;
  finalDesc: string;
} | null {
  // Handle nested *italics* inside **bold** (including trailing ***), e.g.:
  // **Treaty Oak Revival — *All Albums & Talco Tapes Anthology***
  // **Artist - Track:** inline desc
  // **Album** by Artist: desc
  // **Artist** — *Album* (Year)
  const boldMatch =
    /^\*\*((?:[^*]|\*[^*]+\*)+?)\*\*\s*(.*)$/.exec(body) ??
    /^\*\*((?:(?!\*\*).)+)\*\*\s*(.*)$/.exec(body);
  if (!boldMatch) return null;

  const boldRaw = boldMatch[1].trim();
  const rest = boldMatch[2].trim();

  if (boldRaw.endsWith(":")) {
    return {
      headCandidate: boldRaw.slice(0, -1).trim(),
      finalDesc: rest,
    };
  }

  if (!rest) {
    return {
      headCandidate: boldRaw,
      finalDesc: "",
    };
  }

  if (rest.startsWith(":")) {
    return {
      headCandidate: boldRaw,
      finalDesc: rest.slice(1).trim(),
    };
  }

  const afterBoldBy = /^by\s+([^:]+)(?::\s*(.*))?$/i.exec(rest);
  if (afterBoldBy) {
    return {
      headCandidate: `${boldRaw} by ${afterBoldBy[1].trim()}`,
      finalDesc: (afterBoldBy[2] ?? "").trim(),
    };
  }

  if (/^[–—-]/.test(rest)) {
    return {
      headCandidate: `${boldRaw} ${rest}`.trim(),
      finalDesc: "",
    };
  }

  return null;
}

export function parseYearSlotValue(raw: string): number | undefined {
  const match = /^\s*((?:19|20)\d{2})\s*$/.exec(raw);
  return match ? Number(match[1]) : undefined;
}

export function getItemYearInput(item: ParsedMarkdownAlbumItem): string {
  if (item.yearInput !== undefined) return item.yearInput;
  return item.year !== undefined ? String(item.year) : "";
}

export function transformItemMetadataSlots(
  item: ParsedMarkdownAlbumItem,
  transform: MetadataSlotTransform,
): ParsedMarkdownAlbumItem {
  const artist = item.artist;
  const album = item.title;
  const yearStr = getItemYearInput(item);

  let nextArtist = artist;
  let nextAlbum = album;
  let nextYearStr = yearStr;

  switch (transform) {
    case "swap-artist-album":
      nextArtist = album;
      nextAlbum = artist;
      break;
    case "swap-album-year":
      nextAlbum = yearStr;
      nextYearStr = album;
      break;
    case "swap-artist-year":
      nextArtist = yearStr;
      nextYearStr = artist;
      break;
    case "rotate-forward":
      // Artist -> Album -> Year -> Artist
      nextArtist = yearStr;
      nextAlbum = artist;
      nextYearStr = album;
      break;
    case "rotate-backward":
      // Album -> Artist, Year -> Album, Artist -> Year
      nextArtist = album;
      nextAlbum = yearStr;
      nextYearStr = artist;
      break;
  }

  return {
    ...item,
    artist: nextArtist,
    title: nextAlbum,
    yearInput: nextYearStr,
    year: parseYearSlotValue(nextYearStr),
  };
}

export function transformPlaylistMetadataSlots(
  items: ParsedMarkdownAlbumItem[],
  transform: MetadataSlotTransform,
  onlySelected = false,
): ParsedMarkdownAlbumItem[] {
  return items.map((item) => {
    if (onlySelected && !item.selected) return item;
    return transformItemMetadataSlots(item, transform);
  });
}

function splitEntityNames(raw: string): string[] | undefined {
  const cleaned = raw
    .replace(/\.$/, "")
    .replace(/,\s+and\s+/gi, ", ")
    .replace(/\s+&\s+/g, ", ")
    .replace(/\s+and\s+/gi, ", ");
  return normalizeStringList(cleaned);
}

function parseEnergyWordOrScale(raw: string): number | undefined {
  const scaled = normalizeScaleRating(raw);
  if (scaled !== undefined) return scaled;
  const lower = raw.toLowerCase();
  if (/\b(?:ambient|very low|whisper|calm|sleep)\b/.test(lower)) return 1;
  if (/\b(?:low|gentle|relaxed|subdued)\b/.test(lower)) return 2;
  if (/\b(?:mid|medium|moderate|steady)\b/.test(lower)) return 3;
  if (/\b(?:high|energetic|urgent|intense|upbeat)\b/.test(lower)) return 4;
  if (/\b(?:explosive|peak|relentless|ferocious|climax)\b/.test(lower)) return 5;
  return undefined;
}

function parseValenceWordOrScale(raw: string): number | undefined {
  const scaled = normalizeScaleRating(raw);
  if (scaled !== undefined) return scaled;
  const lower = raw.toLowerCase();
  if (/\b(?:bleak|despair|grim|ominous)\b/.test(lower)) return 1;
  if (/\b(?:dark|melanchol\w*|brooding|moody|somber)\b/.test(lower)) return 2;
  if (/\b(?:bittersweet|wistful|mixed|neutral)\b/.test(lower)) return 3;
  if (/\b(?:warm|hopeful|uplifting|bright)\b/.test(lower)) return 4;
  if (/\b(?:euphoric|joyful|sunny|radiant)\b/.test(lower)) return 5;
  return undefined;
}

function parsePaceValue(raw: string): TempoPace | undefined {
  const lower = raw.toLowerCase();
  if (/\b(?:slow|unhurried|glacial|downtempo|ballad|sparse)\b/.test(lower)) {
    return "slow";
  }
  if (/\b(?:driving|fast|upbeat|motorik|punk-tempo|propulsive|uptempo)\b/.test(lower)) {
    return "driving";
  }
  if (/\b(?:mid|medium|moderate|mid-tempo|midtempo|steady|groove)\b/.test(lower)) {
    return "mid";
  }
  return undefined;
}

function parseVocalPresenceValue(raw: string): VocalPresence | undefined {
  const lower = raw.toLowerCase();
  if (/\b(?:instrumental|no vocals|wordless)\b/.test(lower)) {
    return "instrumental";
  }
  if (/\b(?:sparse|minimal vocals|occasional|wordless vocals)\b/.test(lower)) {
    return "sparse";
  }
  if (/\b(?:vocal|sung|spoken|narration|harmonies)\b/.test(lower)) {
    return "vocal";
  }
  return undefined;
}

function parseArcRoleValue(raw: string): PlaylistArcRole | undefined {
  const lower = raw.toLowerCase();
  if (/\bopener\b/.test(lower)) return "opener";
  if (/\banchor\b/.test(lower)) return "anchor";
  if (/\bbridge\b/.test(lower)) return "bridge";
  if (/\b(?:peak|climax)\b/.test(lower)) return "peak";
  if (/\bcontrast\b/.test(lower)) return "contrast";
  if (/\bcloser\b/.test(lower)) return "closer";
  return undefined;
}

function applyStructuredAttribute(
  item: ParsedMarkdownAlbumItem,
  rawHeader: string,
  rawValue: string,
): boolean {
  const header = rawHeader.trim().toLowerCase();
  const val = rawValue.trim();
  if (!val) return false;

  if (/^(?:label|record label)$/.test(header)) {
    item.label = val.replace(/\.$/, "");
    return true;
  }
  if (/^(?:origin|scene|region|hometown)$/.test(header)) {
    item.origin = val.replace(/\.$/, "");
    return true;
  }
  if (/^(?:producers?|produced by)$/.test(header)) {
    const list = splitEntityNames(val);
    if (list) item.producers = normalizeStringList([...(item.producers ?? []), ...list]);
    return true;
  }
  if (/^(?:influences?|associated acts?|lineage|for fans of)$/.test(header)) {
    const list = splitEntityNames(val);
    if (list) item.influences = normalizeStringList([...(item.influences ?? []), ...list]);
    return true;
  }
  if (/^(?:intersecting axes?|axes|pillars?)$/.test(header)) {
    const list = splitEntityNames(val);
    if (list) {
      item.axes = normalizeStringList([...(item.axes ?? []), ...list]);
      item.influences = normalizeStringList([
        ...(item.influences ?? []),
        ...list,
      ]);
    }
    return false; // Also keep Intersecting Axes readable in notes
  }
  if (header === "energy") {
    const e = parseEnergyWordOrScale(val);
    if (e !== undefined) item.energy = e;
    return e !== undefined;
  }
  if (/^(?:valence|tone)$/.test(header)) {
    const v = parseValenceWordOrScale(val);
    if (v !== undefined) item.valence = v;
    return v !== undefined;
  }
  if (/^(?:pace|tempo)$/.test(header)) {
    const p = parsePaceValue(val);
    if (p) item.pace = p;
    return Boolean(p);
  }
  if (/^(?:vocals?|vocal style|vocal presence)$/.test(header)) {
    const vs = parseVocalPresenceValue(val);
    if (vs) item.vocalStyle = vs;
    return Boolean(vs);
  }
  if (/^moods?$/.test(header)) {
    const list = normalizeTags(val.split(/[,;/]+/));
    if (list.length > 0) item.moods = normalizeTags([...(item.moods ?? []), ...list]);
    return true;
  }
  if (/^(?:textures?|production|sonic texture)$/.test(header)) {
    const list = normalizeTags(val.split(/[,;/]+/));
    if (list.length > 0) {
      item.textures = normalizeTags([...(item.textures ?? []), ...list]);
    }
    return true;
  }
  if (/^themes?$/.test(header)) {
    const list = normalizeTags(val.split(/[,;/]+/));
    if (list.length > 0) item.themes = normalizeTags([...(item.themes ?? []), ...list]);
    return true;
  }
  if (/^(?:arc role|sequence role|playlist role)$/.test(header)) {
    const role = parseArcRoleValue(val);
    if (role) item.arcRole = role;
    return Boolean(role);
  }
  return false;
}

function dedupeItems(
  items: ParsedMarkdownAlbumItem[],
): ParsedMarkdownAlbumItem[] {
  const byKey = new Map<string, ParsedMarkdownAlbumItem>();
  const ordered: ParsedMarkdownAlbumItem[] = [];

  for (const item of items) {
    const ytKey = item.youtubePlaylistId
      ? `yt:${item.youtubePlaylistId}`
      : item.youtubeVideoId
        ? `ytv:${item.youtubeVideoId}`
        : null;
    const nameKey = `name:${slugifyPart(item.artist)}--${slugifyPart(item.title)}`;

    const existing =
      (ytKey ? byKey.get(ytKey) : undefined) ?? byKey.get(nameKey);

    if (!existing) {
      if (ytKey) byKey.set(ytKey, item);
      byKey.set(nameKey, item);
      ordered.push(item);
      continue;
    }

    // Merge richer info into existing entry
    if (!existing.youtubePlaylistId && item.youtubePlaylistId) {
      existing.youtubePlaylistId = item.youtubePlaylistId;
      existing.sourceUrl = item.sourceUrl;
      byKey.set(`yt:${item.youtubePlaylistId}`, existing);
    }
    if (!existing.youtubeVideoId && item.youtubeVideoId) {
      existing.youtubeVideoId = item.youtubeVideoId;
      existing.sourceUrl = existing.sourceUrl ?? item.sourceUrl;
      byKey.set(`ytv:${item.youtubeVideoId}`, existing);
    }
    if (!existing.year && item.year) existing.year = item.year;
    if (!existing.energy && item.energy) existing.energy = item.energy;
    if (!existing.valence && item.valence) existing.valence = item.valence;
    if (!existing.pace && item.pace) existing.pace = item.pace;
    if (!existing.vocalStyle && item.vocalStyle) existing.vocalStyle = item.vocalStyle;
    if (!existing.label && item.label) existing.label = item.label;
    if (!existing.origin && item.origin) existing.origin = item.origin;
    if (!existing.arcRole && item.arcRole) existing.arcRole = item.arcRole;
    if (item.producers?.length) {
      existing.producers = normalizeStringList([
        ...(existing.producers ?? []),
        ...item.producers,
      ]);
    }
    if (item.influences?.length) {
      existing.influences = normalizeStringList([
        ...(existing.influences ?? []),
        ...item.influences,
      ]);
    }
    if (item.axes?.length) {
      existing.axes = normalizeStringList([
        ...(existing.axes ?? []),
        ...item.axes,
      ]);
    }
    if (item.moods?.length) {
      existing.moods = normalizeTags([...(existing.moods ?? []), ...item.moods]);
    }
    if (item.textures?.length) {
      existing.textures = normalizeTags([
        ...(existing.textures ?? []),
        ...item.textures,
      ]);
    }
    if (item.themes?.length) {
      existing.themes = normalizeTags([
        ...(existing.themes ?? []),
        ...item.themes,
      ]);
    }
    if (item.notes) {
      if (!existing.notes) {
        existing.notes = item.notes;
      } else if (!existing.notes.includes(item.notes)) {
        existing.notes = `${existing.notes} · ${item.notes}`;
      }
    }
    existing.tags = normalizeTags([...existing.tags, ...item.tags]);
    if (item.sections && item.sections.length > 0) {
      existing.sections = Array.from(
        new Set([...(existing.sections ?? []), ...item.sections]),
      );
    }
    if (item.confidence === "high") {
      existing.confidence = "high";
      existing.selected = true;
    }
  }

  return ordered;
}

function parseTableBlock(
  tableLines: string[],
  sectionTags: string[],
  sectionHeading: string,
  sectionName?: string,
): { items: ParsedMarkdownAlbumItem[]; consumedAsAlbums: boolean } {
  if (tableLines.length < 3) return { items: [], consumedAsAlbums: false };

  const parseCells = (row: string) =>
    row
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim());

  const headers = parseCells(tableLines[0]).map((h) => h.toLowerCase());
  const sep = parseCells(tableLines[1]);
  if (!sep.every((c) => /^:?-{2,}:?$/.test(c))) {
    return { items: [], consumedAsAlbums: false };
  }

  const albumCol = headers.findIndex((h) =>
    /\b(?:album|set title|mix title|title|record|release|entry)\b/.test(h),
  );
  const artistCol = headers.findIndex((h) =>
    /\b(?:artist|band|performer|dj|curator|collective|duo)\b/.test(h),
  );
  const yearCol = headers.findIndex((h) => /\b(?:year|released)\b/.test(h));
  const urlCol = headers.findIndex((h) =>
    /\b(?:youtube|url|link|stream)\b/.test(h),
  );
  const orderCol = headers.findIndex((h) =>
    /^(?:order|#|no\.?|rank|index)$/i.test(h.trim()),
  );
  const structuredHeaderCols = headers
    .map((h, idx) => {
      if (idx === albumCol || idx === artistCol || idx === yearCol || idx === urlCol || idx === orderCol) {
        return null;
      }
      if (
        /^(?:label|record label|origin|scene|region|hometown|producers?|produced by|influences?|associated acts?|lineage|for fans of|intersecting axes?|axes|pillars?|energy|valence|pace|tempo|vocals?|vocal style|vocal presence|moods?|textures?|production|sonic texture|themes?|arc role|sequence role|playlist role)$/i.test(
          h.trim(),
        )
      ) {
        return { idx, header: h.trim() };
      }
      return null;
    })
    .filter((entry): entry is { idx: number; header: string } => entry !== null);
  const structuredColIndices = new Set(structuredHeaderCols.map((c) => c.idx));
  const notesCols = headers
    .map((h, idx) => {
      if (
        idx === albumCol ||
        idx === artistCol ||
        idx === yearCol ||
        idx === urlCol ||
        idx === orderCol ||
        structuredColIndices.has(idx)
      ) {
        return -1;
      }
      if (
        /\b(?:sonic|focus|role|genre|style|anchor|mood|vocal|guitar|tone|cadence|notes|description|why|vibe|axes|sound)\b/.test(
          h,
        ) ||
        h.trim().length > 0
      ) {
        return idx;
      }
      return -1;
    })
    .filter((i) => i >= 0);

  // Skip artist-only ranking tables or summary mood tables without artist/album pairing
  if (albumCol === -1) {
    return { items: [], consumedAsAlbums: false };
  }

  const items: ParsedMarkdownAlbumItem[] = [];
  for (let r = 2; r < tableLines.length; r++) {
    const cells = parseCells(tableLines[r]);
    const rawAlbumCell = cells[albumCol] ?? "";
    const rawArtistCell = artistCol >= 0 ? cells[artistCol] ?? "" : "";
    if (!rawAlbumCell) continue;

    let artist = stripMarkdownFormatting(rawArtistCell);
    let title = "";
    let year: number | undefined;

    if (artistCol === albumCol || artistCol === -1) {
      const split = splitArtistAndTitle(rawAlbumCell);
      artist = split.artist;
      title = split.title;
      year = split.year;
    } else {
      const parsedTitle = extractYearFromText(
        stripMarkdownFormatting(rawAlbumCell),
      );
      title = parsedTitle.cleaned;
      year = parsedTitle.year;
    }

    if (yearCol >= 0 && !year) {
      const yNum = Number(stripMarkdownFormatting(cells[yearCol] ?? ""));
      if (yNum >= 1900 && yNum <= 2100) year = yNum;
    }

    // Extract YouTube link from dedicated URL column or any cell in the row
    const urlSearchCells =
      urlCol >= 0 ? [cells[urlCol] ?? "", ...cells] : cells;
    let youtubePlaylistId: string | undefined;
    let youtubeVideoId: string | undefined;
    let sourceUrl: string | undefined;
    for (const cell of urlSearchCells) {
      for (const extracted of extractUrlsFromLine(cell)) {
        const yt = parseYouTubeInput(extracted.unwrappedUrl);
        if (yt) {
          youtubePlaylistId = yt.youtubePlaylistId;
          youtubeVideoId = yt.youtubeVideoId;
          sourceUrl = yt.sourceUrl;
          break;
        }
        if (!sourceUrl) {
          sourceUrl = sanitizeHttpUrl(extracted.unwrappedUrl);
        }
      }
      if (youtubePlaylistId || youtubeVideoId) break;
    }

    const notesParts = notesCols
      .map((idx) => stripMarkdownFormatting(cells[idx] ?? ""))
      .filter((txt) => txt && !/^https?:\/\//i.test(txt));

    if (!title) continue;

    const hasYt = Boolean(youtubePlaylistId || youtubeVideoId);
    const isResolvedArtist = Boolean(artist && artist !== "Unknown Artist");
    const rowItem: ParsedMarkdownAlbumItem = {
      tempId: generateId("imp"),
      title,
      artist: artist || "Unknown Artist",
      year,
      kind: inferKind(title, sectionHeading, false, true),
      notes: notesParts.length > 0 ? notesParts.join(" · ") : undefined,
      tags: sectionTags,
      ...(sectionName ? { sections: [sectionName] } : {}),
      youtubePlaylistId,
      youtubeVideoId,
      sourceUrl,
      confidence: hasYt ? "high" : isResolvedArtist ? "medium" : "low",
      selected: hasYt || isResolvedArtist,
      rawSource: tableLines[r],
    };
    for (const col of structuredHeaderCols) {
      const val = stripMarkdownFormatting(cells[col.idx] ?? "");
      if (val) applyStructuredAttribute(rowItem, col.header, val);
    }
    items.push(rowItem);
  }

  return { items, consumedAsAlbums: items.length > 0 };
}

function detectSubsectionHeadingLevel(lines: readonly string[]): 2 | 3 {
  let inFence = false;
  let hasH2 = false;
  let hasH3 = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (/^```/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{2,3})\s+(.+)$/.exec(trimmed);
    if (!match) continue;
    const plainH = stripMarkdownFormatting(match[2].trim());
    if (STRUCTURAL_HEADING_RE.test(plainH)) continue;
    const isNumberedAlbumHeading =
      /^\d+\.\s+/.test(plainH) &&
      splitArtistAndTitle(plainH.replace(/^\d+\.\s+/, "")).artist !==
        "Unknown Artist";
    if (isNumberedAlbumHeading) continue;

    if (match[1].length === 2) hasH2 = true;
    else if (match[1].length === 3) hasH3 = true;
  }

  return hasH3 ? 3 : hasH2 ? 2 : 2;
}

function pruneProseLessHeadings(blocks: readonly string[]): string[] {
  const hasProseAtLevel = new Set<number>();
  const kept: string[] = [];

  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i];
    const match = /^(#{2,3})\s+/.exec(block);
    if (!match) {
      kept.push(block);
      hasProseAtLevel.add(2);
      hasProseAtLevel.add(3);
      continue;
    }

    const level = match[1].length;
    if (hasProseAtLevel.has(level)) {
      kept.push(block);
    }
    // Clear this level and deeper so earlier sibling headings cannot inherit prose after this boundary.
    for (let lvl = level; lvl <= 3; lvl++) {
      hasProseAtLevel.delete(lvl);
    }
  }

  return kept.reverse();
}

export function parseMarkdownPlaylist(
  fileName: string,
  rawMarkdown: string,
): ParsedMarkdownPlaylist {
  const lines = rawMarkdown.replace(/\r\n/g, "\n").split("\n");
  const sectionHeadingLevel = detectSubsectionHeadingLevel(lines);
  const warnings: string[] = [];
  const items: ParsedMarkdownAlbumItem[] = [];
  const referenceLinks: ReferenceLink[] = [];
  const proseBlocks: string[] = [];

  let playlistName = "";
  let currentHeading = "";
  let currentSectionName: string | undefined;
  let currentSectionTags: string[] = [];
  let inCodeFence = false;
  let lastAlbumItem: ParsedMarkdownAlbumItem | null = null;
  let recentNumberedItems: ParsedMarkdownAlbumItem[] = [];
  let inYouTubeUrlListMode = false;
  let orphanUrlCursor = 0;

  const pushItem = (
    draft: Omit<ParsedMarkdownAlbumItem, "sections">,
  ): ParsedMarkdownAlbumItem => {
    const created: ParsedMarkdownAlbumItem = {
      ...draft,
      ...(currentSectionName ? { sections: [currentSectionName] } : {}),
    };
    items.push(created);
    lastAlbumItem = created;
    return created;
  };

  let paragraphBuffer: string[] = [];
  const flushParagraph = () => {
    if (paragraphBuffer.length > 0) {
      const joined = paragraphBuffer.join(" ").trim();
      if (joined) proseBlocks.push(joined);
      paragraphBuffer = [];
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (/^```/.test(trimmed)) {
      flushParagraph();
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    if (!trimmed) {
      flushParagraph();
      continue;
    }

    // Horizontal dividers & AI chat markers
    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      flushParagraph();
      lastAlbumItem = null;
      inYouTubeUrlListMode = false;
      continue;
    }
    if (
      /^>\s*\*\*You\*\*/i.test(trimmed) ||
      /^>\s*You said\b/i.test(trimmed) ||
      trimmed === ">" ||
      /^\*\*Gemini\*\*$/i.test(trimmed)
    ) {
      flushParagraph();
      continue;
    }

    // Top H1 title
    if (/^#\s+/.test(trimmed)) {
      flushParagraph();
      if (!playlistName) {
        playlistName = cleanPlaylistHeading(trimmed);
      }
      continue;
    }

    // Section Headings (##, ###, ####)
    const headingMatch = /^(#{2,4})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      flushParagraph();
      lastAlbumItem = null;
      inYouTubeUrlListMode = false;
      recentNumberedItems = [];
      const headingLevel = headingMatch[1].length;
      const rawH = headingMatch[2].trim();
      const plainH = stripMarkdownFormatting(rawH);
      currentHeading = plainH;
      currentSectionTags = extractSectionTags(plainH);
      const isStructural = STRUCTURAL_HEADING_RE.test(plainH);
      const isNumberedAlbumHeading =
        /^\d+\.\s+/.test(plainH) &&
        splitArtistAndTitle(plainH.replace(/^\d+\.\s+/, "")).artist !==
          "Unknown Artist";
      if (isStructural) {
        currentSectionName = undefined;
      } else {
        if (!isNumberedAlbumHeading) {
          if (headingLevel === sectionHeadingLevel) {
            currentSectionName =
              plainH.replace(/^(?:\d+|[IVX]+)\.\s+/i, "").trim() || plainH;
          } else if (headingLevel < sectionHeadingLevel) {
            // Higher-level heading (e.g. ## when ### divides sub sections) resets section until next ###
            currentSectionName = undefined;
          }
        }
        proseBlocks.push(`${headingMatch[1]} ${plainH}`);
      }
      continue;
    }

    // Separate **YouTube URLs:** block header (atmospheric-heartland style)
    if (/^\*\*YouTube URLs?:?\*\*$/i.test(trimmed)) {
      flushParagraph();
      inYouTubeUrlListMode = true;
      orphanUrlCursor = 0;
      continue;
    }

    // Markdown table block
    if (trimmed.startsWith("|")) {
      flushParagraph();
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tableLines.push(lines[i]);
        i += 1;
      }
      i -= 1;

      const parsedTable = parseTableBlock(
        tableLines,
        currentSectionTags,
        currentHeading,
        currentSectionName,
      );
      if (parsedTable.consumedAsAlbums) {
        items.push(...parsedTable.items);
        lastAlbumItem = parsedTable.items[parsedTable.items.length - 1] ?? null;
      }
      continue;
    }

    // Key/Value Album + Artist block (**Album:** ... followed by **Artist:** ...)
    const kvAlbumMatch = /^\*\*Album:\*\*\s*(.+)$/i.exec(trimmed);
    if (kvAlbumMatch) {
      flushParagraph();
      const parsedTitle = extractYearFromText(
        stripMarkdownFormatting(kvAlbumMatch[1]),
      );
      let artist = "Unknown Artist";
      if (i + 1 < lines.length) {
        const kvArtistMatch = /^\*\*Artist:\*\*\s*(.+)$/i.exec(
          lines[i + 1].trim(),
        );
        if (kvArtistMatch) {
          artist = stripMarkdownFormatting(kvArtistMatch[1]);
          i += 1;
        }
      }
      pushItem({
        tempId: generateId("imp"),
        title: parsedTitle.cleaned,
        artist,
        year: parsedTitle.year,
        kind: "album",
        tags: currentSectionTags,
        confidence: "high",
        selected: true,
        rawSource: kvAlbumMatch[0],
      });
      continue;
    }

    const lineUrls = extractUrlsFromLine(trimmed);
    const nextLine = i + 1 < lines.length ? lines[i + 1].trim() : "";
    const nextLineUrls = nextLine ? extractUrlsFromLine(nextLine) : [];

    // Two-line pattern: Line i is label/bullet without URL, line i+1 is solely a URL
    if (
      lineUrls.length === 0 &&
      nextLineUrls.length === 1 &&
      isOnlyUrlLine(nextLine)
    ) {
      flushParagraph();
      const urlInfo = nextLineUrls[0];
      const ytParsed = parseYouTubeInput(urlInfo.unwrappedUrl);
      const labelRaw = trimmed.replace(/^[-*]\s+/, "");

      if (ytParsed) {
        const { artist, title, year } = splitArtistAndTitle(labelRaw);
        pushItem({
          tempId: generateId("imp"),
          title: title || labelRaw,
          artist,
          year,
          kind: inferKind(title, currentHeading, false),
          tags: currentSectionTags,
          youtubePlaylistId: ytParsed.youtubePlaylistId,
          youtubeVideoId: ytParsed.youtubeVideoId,
          sourceUrl: ytParsed.sourceUrl,
          confidence: "high",
          selected: true,
          rawSource: `${trimmed}\n${nextLine}`,
        });
      } else {
        referenceLinks.push({
          label: stripMarkdownFormatting(labelRaw) || urlInfo.unwrappedUrl,
          url: urlInfo.unwrappedUrl,
        });
      }
      i += 1;
      continue;
    }

    // Line contains YouTube/external URL(s)
    if (lineUrls.length > 0) {
      const ytMatches = lineUrls
        .map((u) => ({ u, yt: parseYouTubeInput(u.unwrappedUrl) }))
        .filter((x): x is { u: ExtractedUrl; yt: NonNullable<ReturnType<typeof parseYouTubeInput>> } =>
          Boolean(x.yt),
        );

      const rawWithoutUrls = trimmed
        .replace(/^[-*]\s+/, "")
        .replace(/\[([^\]]*)\]\(https?:\/\/[^)]+\)/g, "$1")
        .replace(/https?:\/\/\S+/g, "")
        .replace(/[*_`]+/g, "")
        .trim();

      // Sub-bullet under an album item like "* **YouTube Link:** [url](url)"
      if (lastAlbumItem && URL_ATTRIBUTE_LABEL_RE.test(rawWithoutUrls)) {
        flushParagraph();
        if (ytMatches.length > 0) {
          const first = ytMatches[0];
          lastAlbumItem.youtubePlaylistId = first.yt.youtubePlaylistId;
          lastAlbumItem.youtubeVideoId = first.yt.youtubeVideoId;
          lastAlbumItem.sourceUrl = first.yt.sourceUrl;
          lastAlbumItem.confidence = "high";
          lastAlbumItem.selected = true;
          if (lastAlbumItem.kind === "track" && first.yt.youtubePlaylistId) {
            lastAlbumItem.kind = "album";
          }
        } else {
          const fallbackUrl = sanitizeHttpUrl(lineUrls[0].unwrappedUrl);
          if (fallbackUrl && !lastAlbumItem.sourceUrl) {
            lastAlbumItem.sourceUrl = fallbackUrl;
          }
        }
        continue;
      }

      if (ytMatches.length > 0) {
        flushParagraph();
        const first = ytMatches[0];

        // Bare URL under **YouTube URLs:** paired with earlier numbered list
        if (
          inYouTubeUrlListMode &&
          recentNumberedItems.length > 0 &&
          orphanUrlCursor < recentNumberedItems.length &&
          (!rawWithoutUrls || parseYouTubeInput(rawWithoutUrls) !== null)
        ) {
          const target = recentNumberedItems[orphanUrlCursor];
          target.youtubePlaylistId = first.yt.youtubePlaylistId;
          target.youtubeVideoId = first.yt.youtubeVideoId;
          target.sourceUrl = first.yt.sourceUrl;
          target.confidence = "high";
          target.selected = true;
          orphanUrlCursor += 1;
          continue;
        }

        const labelText =
          rawWithoutUrls && !parseYouTubeInput(rawWithoutUrls)
            ? rawWithoutUrls
            : first.u.label && !parseYouTubeInput(first.u.label)
              ? first.u.label
              : "";

        const isBullet = /^[-*]\s+/.test(trimmed);
        if (labelText && (isBullet || labelText.length < 110)) {
          const { artist, title, year } = splitArtistAndTitle(labelText);
          pushItem({
            tempId: generateId("imp"),
            title: title || labelText,
            artist,
            year,
            kind: inferKind(title, currentHeading, false),
            tags: currentSectionTags,
            youtubePlaylistId: first.yt.youtubePlaylistId,
            youtubeVideoId: first.yt.youtubeVideoId,
            sourceUrl: first.yt.sourceUrl,
            confidence: "high",
            selected: true,
            rawSource: trimmed,
          });
        } else {
          // Prose sentence with embedded link: preserve prose AND extract playable item
          if (!isBullet) {
            proseBlocks.push(stripMarkdownFormatting(trimmed));
          }
          const fallbackLabel =
            first.u.label && !parseYouTubeInput(first.u.label)
              ? first.u.label
              : `YouTube ${first.yt.youtubePlaylistId ?? first.yt.youtubeVideoId}`;
          const { artist, title, year } = splitArtistAndTitle(fallbackLabel);
          pushItem({
            tempId: generateId("imp"),
            title,
            artist,
            year,
            kind: inferKind(title, currentHeading, false),
            tags: currentSectionTags,
            youtubePlaylistId: first.yt.youtubePlaylistId,
            youtubeVideoId: first.yt.youtubeVideoId,
            sourceUrl: first.yt.sourceUrl,
            confidence: "medium",
            selected: true,
            rawSource: trimmed,
          });
        }
        continue;
      }
    }

    // Bullet or Numbered List Item (without URL)
    const bulletMatch = /^(?:[-*]|\d+\.)\s+(.+)$/.exec(trimmed);
    if (bulletMatch) {
      flushParagraph();
      const isNumbered = /^\d+\./.test(trimmed);
      const body = bulletMatch[1].trim();
      const plainBody = stripMarkdownFormatting(body);

      // Check if attribute sub-bullet for the previous album item
      const attrMatch = ATTRIBUTE_PREFIX_RE.exec(plainBody);
      if (attrMatch && lastAlbumItem) {
        const cleanedAttr = plainBody.trim();
        const colonIdx = cleanedAttr.indexOf(":");
        const headerPart = colonIdx >= 0 ? cleanedAttr.slice(0, colonIdx) : "";
        const valPart = colonIdx >= 0 ? cleanedAttr.slice(colonIdx + 1) : "";
        const consumedPurely = applyStructuredAttribute(
          lastAlbumItem,
          headerPart,
          valPart,
        );
        if (!consumedPurely) {
          lastAlbumItem.notes = lastAlbumItem.notes
            ? `${lastAlbumItem.notes} · ${cleanedAttr}`
            : cleanedAttr;
        }
        continue;
      }

      // Skip obvious summary/strategy/genre-analysis bullets -> fold into playlist prose
      if (NON_ALBUM_BULLET_PREFIX_RE.test(plainBody)) {
        lastAlbumItem = null;
        proseBlocks.push(`* ${plainBody}`);
        continue;
      }

      // Check bold-headed album patterns:
      // 1) * **Artist – *Album* (Year):** inline description
      // 2) * **Artist – *Album* (Year)** / 1. **Artist — *Title***
      // 3) * **Album** by Artist: description
      // 4) 1. **Artist - Track:** description / * **Artist** — *Album* (Year)
      const boldParts = extractBoldBulletParts(body);
      if (boldParts) {
        const { headCandidate, finalDesc } = boldParts;
        const hasAlbumSeparator =
          /[–—]|\s-\s|\sby\s/i.test(stripMarkdownFormatting(headCandidate)) ||
          /\*[^*]+\*/.test(headCandidate);

        if (hasAlbumSeparator) {
          const { artist, title, year } = splitArtistAndTitle(headCandidate);
          if (title) {
            const albumSignals = hasAlbumMetadataSignals(
              headCandidate,
              currentHeading,
              year,
            );
            const item = pushItem({
              tempId: generateId("imp"),
              title,
              artist,
              year,
              kind: inferKind(title, currentHeading, isNumbered, albumSignals),
              notes: finalDesc
                ? stripMarkdownFormatting(finalDesc)
                : undefined,
              tags: currentSectionTags,
              confidence:
                artist !== "Unknown Artist" ? "medium" : "low",
              selected: artist !== "Unknown Artist",
              rawSource: trimmed,
            });
            if (isNumbered) {
              recentNumberedItems.push(item);
            }
            continue;
          }
        }
      }

      // Fallback for plain unformatted album list entries:
      // e.g. "- Artist - Album (Year)", "- Artist — Album", "1. Artist — *Album* (1998)"
      if (
        plainBody.length <= 140 &&
        !/[.!?]$/.test(plainBody) &&
        (/[–—]|\s-\s/.test(plainBody) || /\((?:19|20)\d{2}\)/.test(plainBody))
      ) {
        const { artist, title, year } = splitArtistAndTitle(body);
        const looksLikeProse =
          artist.split(/\s+/).length > 7 ||
          title.split(/\s+/).length > 10 ||
          /^(?:note|tip|warning|summary|goal|rule|step|total)\b/i.test(artist);
        if (
          title &&
          artist !== "Unknown Artist" &&
          !looksLikeProse &&
          (year !== undefined || /[–—]|\s-\s/.test(plainBody))
        ) {
          const albumSignals = hasAlbumMetadataSignals(
            body,
            currentHeading,
            year,
          );
          const item = pushItem({
            tempId: generateId("imp"),
            title,
            artist,
            year,
            kind: inferKind(title, currentHeading, isNumbered, albumSignals),
            tags: currentSectionTags,
            confidence: year !== undefined ? "medium" : "low",
            selected: true,
            rawSource: trimmed,
          });
          if (isNumbered) {
            recentNumberedItems.push(item);
          }
          continue;
        }
      }

      // Non-album bullet (e.g. prose bullet or brainstorm note)
      lastAlbumItem = null;
      proseBlocks.push(`* ${plainBody}`);
      continue;
    }

    // Regular prose line
    lastAlbumItem = null;
    paragraphBuffer.push(stripMarkdownFormatting(trimmed));
  }

  flushParagraph();

  const finalName = playlistName || titleCaseFromFilename(fileName);
  const { timeSlot, season } = detectTimeSlotAndSeason(fileName, finalName);

  // Capture section order before deduplication mutates merged multi-section items in place.
  const sectionOrder: string[] = [];
  const seenSections = new Set<string>();
  for (const it of items) {
    for (const sec of it.sections ?? []) {
      const cleaned = sec.trim();
      if (cleaned && !seenSections.has(cleaned)) {
        seenSections.add(cleaned);
        sectionOrder.push(cleaned);
      }
    }
  }

  const dedupedItems = dedupeItems(items);

  const rawFileSlug = normalizeTag(
    fileName.replace(/\.(?:playlist|playlists)\.md$/i, "").replace(/\.md$/i, ""),
  );
  const PLACEHOLDER_SLUGS = new Set([
    "pasted-playlist",
    "pasted",
    "untitled",
    "playlist",
    "notes",
  ]);
  const fileSlugTag = PLACEHOLDER_SLUGS.has(rawFileSlug) ? "" : rawFileSlug;
  const allItemTags = dedupedItems.flatMap((it) => it.tags);
  const playlistTags = normalizeTags([
    ...(fileSlugTag ? [fileSlugTag] : []),
    ...(timeSlot ? [timeSlot] : []),
    ...(season ? [season] : []),
    ...allItemTags.slice(0, 8),
  ]);

  if (dedupedItems.length === 0) {
    warnings.push(
      "No structured album entries found (file may be pure prose or artist-only brainstorm notes).",
    );
  }

  const description = pruneProseLessHeadings(proseBlocks).join("\n\n").trim();

  return {
    fileName,
    playlistName: finalName,
    description,
    tags: playlistTags,
    timeSlot,
    season,
    rotationMode: "sequential",
    ...(sectionOrder.length > 0 ? { sectionOrder } : {}),
    items: dedupedItems,
    referenceLinks,
    warnings,
  };
}

export function parsedMarkdownToRecords(
  parsed: ParsedMarkdownPlaylist,
): {
  albums: AlbumRecord[];
  playlist: GenrePlaylist;
} {
  const now = new Date().toISOString();
  const albums: AlbumRecord[] = [];
  const albumIds: string[] = [];
  const albumSections: Record<string, string[]> = {};
  const activeItemSections = new Set<string>();
  for (const item of parsed.items) {
    if (!item.selected) continue;
    for (const sec of item.sections ?? []) {
      const cleaned = sec.trim();
      if (cleaned) activeItemSections.add(cleaned);
    }
  }
  const sectionOrder: string[] = [];
  const seenSections = new Set<string>();
  for (const rawSec of parsed.sectionOrder ?? []) {
    const cleaned = rawSec.trim();
    if (
      cleaned &&
      activeItemSections.has(cleaned) &&
      !seenSections.has(cleaned)
    ) {
      seenSections.add(cleaned);
      sectionOrder.push(cleaned);
    }
  }
  const albumRoles: Record<string, PlaylistArcRole> = {};
  const albumAxes: Record<string, string[]> = {};

  for (const item of parsed.items) {
    if (!item.selected) continue;

    const id = item.youtubePlaylistId || item.youtubeVideoId
      ? canonicalAlbumId({
          youtubePlaylistId: item.youtubePlaylistId,
          youtubeVideoId: item.youtubeVideoId,
        })
      : buildPendingAlbumId(item.artist, item.title);

    const hasYt = Boolean(item.youtubePlaylistId || item.youtubeVideoId);

    const resolvedYear =
      item.year ??
      (item.yearInput ? parseYearSlotValue(item.yearInput) : undefined);

    const record: AlbumRecord = {
      id,
      title: item.title.trim(),
      artist: item.artist.trim() || "Unknown Artist",
      year: resolvedYear,
      kind: item.kind,
      youtubePlaylistId: item.youtubePlaylistId,
      youtubeVideoId: item.youtubeVideoId,
      sourceUrl: hasYt ? sanitizeHttpUrl(item.sourceUrl) : undefined,
      coverUrl: item.youtubeVideoId
        ? `https://i.ytimg.com/vi/${encodeURIComponent(item.youtubeVideoId)}/hqdefault.jpg`
        : undefined,
      tags: normalizeTags(item.tags),
      notes: item.notes?.trim() || undefined,
      energy: item.energy,
      valence: item.valence,
      pace: item.pace,
      vocalStyle: item.vocalStyle,
      label: item.label?.trim() || undefined,
      origin: item.origin?.trim() || undefined,
      producers: item.producers,
      influences: item.influences,
      moods: item.moods,
      textures: item.textures,
      themes: item.themes,
      linkStatus: hasYt ? "unverified" : "unlinked",
      addedAt: now,
    };

    albums.push(record);
    if (!albumIds.includes(id)) {
      albumIds.push(id);
    }
    if (item.sections && item.sections.length > 0) {
      albumSections[id] = Array.from(
        new Set([...(albumSections[id] ?? []), ...item.sections]),
      );
      for (const sec of item.sections) {
        const cleaned = sec.trim();
        if (cleaned && !seenSections.has(cleaned)) {
          seenSections.add(cleaned);
          sectionOrder.push(cleaned);
        }
      }
    }
    if (item.arcRole) {
      albumRoles[id] = item.arcRole;
    }
    if (item.axes && item.axes.length > 0) {
      albumAxes[id] =
        normalizeStringList([...(albumAxes[id] ?? []), ...item.axes]) ?? [];
    }
  }

  const playlist: GenrePlaylist = {
    id: generateId("pl"),
    name: parsed.playlistName.trim(),
    description: parsed.description.trim(),
    tags: normalizeTags(parsed.tags),
    rotationMode: parsed.rotationMode,
    albumIds,
    ...(Object.keys(albumSections).length > 0 ? { albumSections } : {}),
    ...(sectionOrder.length > 0 ? { sectionOrder } : {}),
    ...(Object.keys(albumRoles).length > 0 ? { albumRoles } : {}),
    ...(Object.keys(albumAxes).length > 0 ? { albumAxes } : {}),
    timeSlot: parsed.timeSlot,
    season: parsed.season,
    referenceLinks:
      parsed.referenceLinks.length > 0 ? parsed.referenceLinks : undefined,
    createdAt: now,
    updatedAt: now,
  };

  return { albums, playlist };
}
