export interface RowBox {
  top: number;
  bottom: number;
  height: number;
}

export interface DragSectionGroup {
  key: string;
  albumIds: string[];
}

/**
 * Computes the next live item order during pointer-based vertical drag.
 * Uses bounded neighbor midpoints to avoid swap oscillation across tall/expanded rows.
 */
export function stepLiveReorder(
  orderedIds: readonly string[],
  draggedId: string,
  clientY: number,
  rectsById: ReadonlyMap<string, RowBox>,
  minIndex = 0,
): string[] {
  let next: string[] | null = null;
  let idx = orderedIds.indexOf(draggedId);
  if (idx === -1) return [...orderedIds];

  const dragRect = rectsById.get(draggedId);
  if (!dragRect) return [...orderedIds];

  const ensureMutable = () => {
    if (!next) next = [...orderedIds];
    return next;
  };

  while (idx > minIndex) {
    const current = next ?? orderedIds;
    const prevId = current[idx - 1];
    const prevRect = rectsById.get(prevId);
    if (!prevRect) break;
    const threshold = Math.min(prevRect.height * 0.5, dragRect.height * 0.85);
    if (clientY <= prevRect.top + threshold) {
      const mut = ensureMutable();
      [mut[idx - 1], mut[idx]] = [mut[idx], mut[idx - 1]];
      idx -= 1;
    } else {
      break;
    }
  }

  if (!next) {
    while (idx < orderedIds.length - 1) {
      const current = next ?? orderedIds;
      const nextId = current[idx + 1];
      const nextRect = rectsById.get(nextId);
      if (!nextRect) break;
      const threshold = Math.min(nextRect.height * 0.5, dragRect.height * 0.85);
      if (clientY >= nextRect.bottom - threshold) {
        const mut = ensureMutable();
        [mut[idx], mut[idx + 1]] = [mut[idx + 1], mut[idx]];
        idx += 1;
      } else {
        break;
      }
    }
  }

  return next ?? [...orderedIds];
}

/**
 * Steps a live vertical drag across section dividers (and empty sections / Back Catalogue).
 * Section headers stay in invariant relative order, and the dragged album cannot move above the first section header.
 */
export function stepLiveCrossSectionReorder(
  groups: readonly DragSectionGroup[],
  draggedAlbumId: string,
  clientY: number,
  albumRects: ReadonlyMap<string, RowBox>,
  sectionRects: ReadonlyMap<string, RowBox>,
): { groups: DragSectionGroup[]; changed: boolean } {
  if (groups.length === 0) {
    return { groups: [], changed: false };
  }

  const tokens: string[] = [];
  const rectsByToken = new Map<string, RowBox>();

  for (const group of groups) {
    const secToken = `sec:${group.key}`;
    tokens.push(secToken);
    const secRect = sectionRects.get(group.key);
    if (secRect) rectsByToken.set(secToken, secRect);

    for (const albumId of group.albumIds) {
      const albToken = `alb:${albumId}`;
      tokens.push(albToken);
      const albRect = albumRects.get(albumId);
      if (albRect) rectsByToken.set(albToken, albRect);
    }
  }

  const draggedToken = `alb:${draggedAlbumId}`;
  const nextTokens = stepLiveReorder(
    tokens,
    draggedToken,
    clientY,
    rectsByToken,
    1,
  );

  const changed = nextTokens.some((tok, i) => tok !== tokens[i]);
  if (!changed) {
    return {
      groups: groups.map((g) => ({ key: g.key, albumIds: [...g.albumIds] })),
      changed: false,
    };
  }

  const nextGroups: DragSectionGroup[] = [];
  for (const tok of nextTokens) {
    if (tok.startsWith("sec:")) {
      nextGroups.push({ key: tok.slice(4), albumIds: [] });
    } else if (tok.startsWith("alb:") && nextGroups.length > 0) {
      nextGroups[nextGroups.length - 1].albumIds.push(tok.slice(4));
    }
  }

  return { groups: nextGroups, changed: true };
}

/** Finds the section key currently containing an album ID in DragSectionGroup[]. */
export function findSectionForAlbum(
  groups: readonly DragSectionGroup[],
  albumId: string,
): string | null {
  for (const group of groups) {
    if (group.albumIds.includes(albumId)) {
      return group.key;
    }
  }
  return null;
}

/**
 * Applies a persisted ID order to playlists (or any keyed items).
 * Unknown IDs are ignored, duplicates skipped, and newly added items append in existing order.
 */
export function applyPlaylistOrder<T extends { id: string }>(
  items: readonly T[],
  order?: readonly string[],
): T[] {
  if (!order || order.length === 0) return [...items];
  const byId = new Map(items.map((item) => [item.id, item]));
  const result: T[] = [];
  const seen = new Set<string>();
  for (const id of order) {
    if (seen.has(id)) continue;
    const found = byId.get(id);
    if (found) {
      seen.add(id);
      result.push(found);
    }
  }
  for (const item of items) {
    if (!seen.has(item.id)) {
      result.push(item);
    }
  }
  return result;
}
