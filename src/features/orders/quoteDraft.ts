import { useKingdeeStore, connectionKey } from '@/store/useKingdeeStore';
import type { OrderKind } from './types';
let draft:
  { id: string; scope: string; file: File; kind: OrderKind } | undefined;
export function offerQuote(file: File, kind: OrderKind) {
  draft = {
    id: crypto.randomUUID(),
    file,
    kind,
    scope: connectionKey(useKingdeeStore.getState()),
  };
  return draft.id;
}
export function quoteDraft(kind: OrderKind) {
  if (
    draft &&
    draft.kind === kind &&
    draft.scope === connectionKey(useKingdeeStore.getState()) &&
    new URLSearchParams(location.search).get('quote') === draft.id
  )
    return draft.file;
}
export function forgetQuote() {
  draft = undefined;
}
useKingdeeStore.subscribe((s, p) => {
  if (connectionKey(s) !== connectionKey(p)) forgetQuote();
});
