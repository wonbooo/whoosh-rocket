import { useCallback, useEffect, useRef, useState } from 'react';

export type AlertSource = 'global' | 'stock';
export type AlertKind = 'above' | 'below' | 'changeUp' | 'changeDown';

export type AlertRule = {
  id: string;
  source: AlertSource;
  symbol: string;
  name: string;
  kind: AlertKind;
  value: number;
  enabled: boolean;
  /** 条件满足后置 true，条件解除后自动复位，避免连续轰炸。 */
  triggered: boolean;
  lastTriggeredAt: number | null;
};

export const ALERTS_STORAGE_KEY = 'deskling.price.alerts';
const MAX_ALERTS = 50;

const KINDS: AlertKind[] = ['above', 'below', 'changeUp', 'changeDown'];

export function alertText(rule: AlertRule): string {
  if (rule.kind === 'above') return `≥ ${rule.value}`;
  if (rule.kind === 'below') return `≤ ${rule.value}`;
  if (rule.kind === 'changeUp') return `涨幅 ≥ ${rule.value}%`;
  return `跌幅 ≥ ${Math.abs(rule.value)}%`;
}

export function evaluateAlert(
  rule: AlertRule,
  price: number,
  changePercent: number,
): boolean {
  if (!Number.isFinite(price) || price <= 0) return false;
  if (rule.kind === 'above') return price >= rule.value;
  if (rule.kind === 'below') return price <= rule.value;
  if (rule.kind === 'changeUp') return changePercent >= rule.value;
  return changePercent <= -Math.abs(rule.value);
}

function validRule(value: unknown): AlertRule | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const source =
    raw.source === 'stock'
      ? 'stock'
      : raw.source === 'global'
        ? 'global'
        : null;
  const kind = KINDS.find((item) => item === raw.kind) ?? null;
  const symbol = typeof raw.symbol === 'string' ? raw.symbol.trim() : '';
  const valueNumber = typeof raw.value === 'number' ? raw.value : Number.NaN;
  if (
    !source ||
    !kind ||
    !symbol ||
    !Number.isFinite(valueNumber) ||
    valueNumber <= 0
  ) {
    return null;
  }
  return {
    id:
      typeof raw.id === 'string' && raw.id
        ? raw.id
        : `${Date.now()}-${Math.random()}`,
    source,
    symbol,
    name: typeof raw.name === 'string' ? raw.name.trim().slice(0, 32) : symbol,
    kind,
    value: valueNumber,
    enabled: raw.enabled !== false,
    triggered: raw.triggered === true,
    lastTriggeredAt:
      typeof raw.lastTriggeredAt === 'number' &&
      Number.isFinite(raw.lastTriggeredAt)
        ? raw.lastTriggeredAt
        : null,
  };
}

export function normalizeAlerts(value: unknown): AlertRule[] {
  if (!Array.isArray(value)) return [];
  const out: AlertRule[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const rule = validRule(item);
    if (!rule || seen.has(rule.id)) continue;
    seen.add(rule.id);
    out.push(rule);
    if (out.length >= MAX_ALERTS) break;
  }
  return out;
}

export function readAlerts(): AlertRule[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(ALERTS_STORAGE_KEY);
    return raw ? normalizeAlerts(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export function writeAlerts(rules: readonly AlertRule[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(
      ALERTS_STORAGE_KEY,
      JSON.stringify(normalizeAlerts(rules)),
    );
    window.dispatchEvent(new Event('deskling:alerts-changed'));
  } catch {
    /* 存储不可用时只影响持久化 */
  }
}

export type NewAlert = Pick<
  AlertRule,
  'source' | 'symbol' | 'name' | 'kind' | 'value'
>;

export function useAlerts() {
  const [rules, setRules] = useState(readAlerts);
  const rulesRef = useRef(rules);
  rulesRef.current = rules;

  useEffect(() => {
    const sync = (): void => setRules(readAlerts());
    window.addEventListener('storage', sync);
    window.addEventListener('deskling:alerts-changed', sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('deskling:alerts-changed', sync);
    };
  }, []);

  const save = useCallback((next: AlertRule[]) => {
    writeAlerts(next);
    setRules(next);
  }, []);

  const add = useCallback(
    (input: NewAlert) => {
      const rule: AlertRule = {
        ...input,
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        enabled: true,
        triggered: false,
        lastTriggeredAt: null,
      };
      save(normalizeAlerts([...rules, rule]));
    },
    [rules, save],
  );

  const remove = useCallback(
    (id: string) => save(rules.filter((rule) => rule.id !== id)),
    [rules, save],
  );

  const toggle = useCallback(
    (id: string) =>
      save(
        rules.map((rule) =>
          rule.id === id
            ? { ...rule, enabled: !rule.enabled, triggered: false }
            : rule,
        ),
      ),
    [rules, save],
  );

  const setTriggered = useCallback(
    (id: string, triggered: boolean) =>
      save(
        rules.map((rule) =>
          rule.id === id
            ? {
                ...rule,
                triggered,
                lastTriggeredAt: triggered ? Date.now() : rule.lastTriggeredAt,
              }
            : rule,
        ),
      ),
    [rules, save],
  );

  /** 一次行情更新里批量落盘，避免多条规则互相覆盖。 */
  const updateTriggered = useCallback(
    (triggeredIds: ReadonlySet<string>, resetIds: ReadonlySet<string>) => {
      if (triggeredIds.size === 0 && resetIds.size === 0) return;
      const next = rulesRef.current.map((rule) => {
        if (triggeredIds.has(rule.id)) {
          return { ...rule, triggered: true, lastTriggeredAt: Date.now() };
        }
        if (resetIds.has(rule.id)) return { ...rule, triggered: false };
        return rule;
      });
      save(next);
    },
    [save],
  );

  return { rules, add, remove, toggle, setTriggered, updateTriggered };
}

export type AlertStore = ReturnType<typeof useAlerts>;
