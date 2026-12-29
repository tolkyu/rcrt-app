import type { PartKind, PartRow, PartWrite } from './types';

export type StoredPart = PartRow & { readonly id: string };

export type PartChange = 'bonus.earned' | 'bonus.cancelled' | 'bonus.restored';

export interface PartStep {
  readonly type: PartChange;
  readonly part: StoredPart;
}

const changeOf = (before: PartRow, after: PartRow): PartChange | null => {
  if (before.state === after.state) return null;
  if (after.state === 'EARNED') return 'bonus.earned';
  if (after.state === 'CANCELLED') return 'bonus.cancelled';
  return after.state === 'PLANNED' ? 'bonus.restored' : null;
};

export function partSteps(
  existing: readonly StoredPart[],
  writes: readonly PartWrite[],
  insertedIds: ReadonlyMap<PartKind, string>,
): { readonly created: StoredPart[]; readonly changed: PartStep[] } {
  const current = new Map(existing.map((part) => [part.kind, part]));
  const created: StoredPart[] = [];
  const changed: PartStep[] = [];
  for (const write of writes) {
    if (write.type === 'delete') continue;
    const before = current.get(write.part.kind);
    const part = {
      ...write.part,
      id: before?.id ?? insertedIds.get(write.part.kind)!,
    };
    current.set(part.kind, part);
    if (!before) {
      created.push(part);
      if (part.state === 'EARNED') changed.push({ type: 'bonus.earned', part });
      if (part.state === 'CANCELLED')
        changed.push({ type: 'bonus.cancelled', part });
      continue;
    }
    if (before.state === 'CANCELLED' && part.state === 'EARNED')
      changed.push({ type: 'bonus.restored', part });
    const type = changeOf(before, part);
    if (type) changed.push({ type, part });
  }
  return { created, changed };
}
