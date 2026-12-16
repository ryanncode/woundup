export interface RowBox {
  top: number;
  bottom: number;
  height: number;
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

  while (idx > 0) {
    const current = next ?? orderedIds;
    const prevId = current[idx - 1];
    const prevRect = rectsById.get(prevId);
    if (!prevRect) break;
    const threshold = Math.min(prevRect.height * 0.5, dragRect.height * 0.85);
    if (clientY < prevRect.top + threshold) {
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
      if (clientY > nextRect.bottom - threshold) {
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
