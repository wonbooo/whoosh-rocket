import { extendedCases } from './extendedCases';
import { supplyCases } from './supplyCases';
import { salesCases } from './salesCases';
import { stockCases } from './stockCases';
import { factoryCases } from './factoryCases';
import { financeCases } from './financeCases';
import { collaborationCases } from './collaborationCases';
import { sections, sectionIds, type Section } from './sections';
import { sources } from './sources';
import type { Scenario } from './definition';

export const scenarios: Scenario[] = [
  ...supplyCases,
  ...salesCases,
  ...stockCases,
  ...factoryCases,
  ...financeCases,
  ...collaborationCases,
  ...extendedCases,
];
const index = new Map(scenarios.map((s) => [s.id, s]));
export const sceneById = (id?: string | null) =>
  id ? index.get(id) : undefined;
export const inSection = (section: Section) =>
  scenarios.filter((s) => s.section === section);
export const searchable = (s: Scenario) =>
  [
    s.name,
    s.purpose,
    ...sections[s.section],
    s.metric.label,
    ...s.sources.flatMap((id) => [sources[id].label, sources[id].form]),
  ]
    .join(' ')
    .toLowerCase();
export const businessSections = sectionIds.map((id) => ({
  id,
  title: sections[id][0],
  scenes: inSection(id),
}));
