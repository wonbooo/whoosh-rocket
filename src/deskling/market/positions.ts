import { useCallback, useEffect, useRef, useState } from 'react';

export type PositionSource = 'global' | 'stock';
export type PositionCurrency = 'CNY' | 'HKD' | 'USD';

export type Position = {
  id: string;
  name: string;
  source: PositionSource;
  symbol: string;
  quantity: number;
  cost: number;
  currency: PositionCurrency;
};

export const POSITIONS_STORAGE_KEY = 'deskling.positions';
const MAX_POSITIONS = 100;

function validPosition(value: unknown): Position | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const source =
    raw.source === 'stock'
      ? 'stock'
      : raw.source === 'global'
        ? 'global'
        : null;
  const currency =
    raw.currency === 'CNY'
      ? 'CNY'
      : raw.currency === 'HKD'
        ? 'HKD'
        : raw.currency === 'USD'
          ? 'USD'
          : null;
  const symbol = typeof raw.symbol === 'string' ? raw.symbol.trim() : '';
  const quantity = typeof raw.quantity === 'number' ? raw.quantity : Number.NaN;
  const cost = typeof raw.cost === 'number' ? raw.cost : Number.NaN;
  if (
    !source ||
    !currency ||
    !symbol ||
    !Number.isFinite(quantity) ||
    quantity <= 0
  )
    return null;
  if (!Number.isFinite(cost) || cost < 0) return null;
  return {
    id:
      typeof raw.id === 'string' && raw.id
        ? raw.id
        : `${Date.now()}-${Math.random()}`,
    name: typeof raw.name === 'string' ? raw.name.trim().slice(0, 32) : symbol,
    source,
    symbol,
    quantity,
    cost,
    currency,
  };
}

export function normalizePositions(value: unknown): Position[] {
  if (!Array.isArray(value)) return [];
  const out: Position[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const position = validPosition(item);
    if (!position || seen.has(position.id)) continue;
    seen.add(position.id);
    out.push(position);
    if (out.length >= MAX_POSITIONS) break;
  }
  return out;
}

export function readPositions(): Position[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(POSITIONS_STORAGE_KEY);
    return raw ? normalizePositions(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export function writePositions(positions: readonly Position[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      POSITIONS_STORAGE_KEY,
      JSON.stringify(normalizePositions(positions)),
    );
    window.dispatchEvent(new Event('deskling:positions-changed'));
  } catch {
    /* 存储不可用时只影响持久化 */
  }
}

export type NewPosition = Pick<
  Position,
  'source' | 'symbol' | 'name' | 'quantity' | 'cost' | 'currency'
>;

export function usePositions() {
  const [positions, setPositions] = useState(readPositions);
  const ref = useRef(positions);
  ref.current = positions;

  useEffect(() => {
    const sync = (): void => setPositions(readPositions());
    window.addEventListener('storage', sync);
    window.addEventListener('deskling:positions-changed', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('deskling:positions-changed', sync);
    };
  }, []);

  const save = useCallback((next: Position[]) => {
    writePositions(next);
    setPositions(next);
  }, []);

  const add = useCallback(
    (input: NewPosition) => {
      const position: Position = {
        ...input,
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      };
      save(normalizePositions([...ref.current, position]));
    },
    [save],
  );

  const remove = useCallback(
    (id: string) => save(ref.current.filter((position) => position.id !== id)),
    [save],
  );

  return { positions, add, remove };
}

export type PositionStore = ReturnType<typeof usePositions>;
