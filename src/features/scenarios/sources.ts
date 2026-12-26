import { schedules } from './schedules';
import { commerce } from './commerce';
import { warehouse } from './warehouse';
import { manufacturing } from './manufacturing';
import { accounting } from './finance';
import { directories } from './directories';
import type { Source } from './source';

const all = {
  ...commerce,
  ...warehouse,
  ...manufacturing,
  ...accounting,
  ...directories,
  ...schedules,
};
export type SourceId = keyof typeof all;
export const sources: Record<SourceId, Source> = all;
export const sourceIds = Object.keys(all) as SourceId[];
