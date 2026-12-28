import { connectionKey, useKingdeeStore } from '@/store/useKingdeeStore';
import type { Run } from '../scenarios/run';
import type { ScenarioSettings } from '../scenarios/settings';
import type { SliceOptions } from '../scenarios/aggregate';
export type LabTransfer = {
  run: Run;
  view: ScenarioSettings;
  options: SliceOptions;
};
let transfer:
  { scope: string; id: string; data: LabTransfer; time: number } | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;
function clearTransfer() {
  transfer = undefined;
  clearTimeout(expiry);
  expiry = undefined;
}
export function transferScene(data: LabTransfer) {
  const scope = connectionKey(useKingdeeStore.getState());
  const id = crypto.randomUUID();
  clearTransfer();
  transfer = { scope, id, data, time: Date.now() };
  expiry = setTimeout(clearTransfer, 60000);
  return id;
}
export function takeScene(id?: string) {
  if (
    !transfer ||
    !id ||
    transfer.id !== id ||
    Date.now() - transfer.time > 60000 ||
    transfer.scope !== connectionKey(useKingdeeStore.getState())
  )
    return undefined;
  return transfer.data;
}
export function releaseScene(id: string) {
  if (transfer?.id === id) clearTransfer();
}
useKingdeeStore.subscribe((s, p) => {
  if (connectionKey(s) !== connectionKey(p)) clearTransfer();
});
