import type { InventoryLine } from '../types';

export function changedLines(base: InventoryLine[], current: InventoryLine[]) {
  const saved = new Map(base.map(l => [l.id, l]));
  return current.filter(line => {
    const prev = saved.get(line.id);
    return !prev || line.counted !== prev.counted || line.endStock !== prev.endStock ||
      line.startStock !== prev.startStock || line.purchases !== prev.purchases ||
      line.sales !== prev.sales || line.stockMode !== prev.stockMode;
  });
}

// Never implicitly replace a measurement made on another device.
export function mergeDraft(lines: InventoryLine[], draft: InventoryLine[]) {
  const conflicts: InventoryLine[] = [];
  const edits = new Map(draft.map(l => [l.id, l]));
  const merged = lines.map(line => {
    const edit = edits.get(line.id);
    if (!edit || edit.productId !== line.productId) return line;
    if (edit.revision === line.revision) return edit;
    if (changedLines([line], [edit]).length) conflicts.push(edit);
    return line;
  });
  return { merged, conflicts };
}
