import { lessons, coursePath } from './course';
import { goals } from './tasks';
import { glossary, problems } from './knowledge';
import { askingMeaning, helpSuggestion, helpTopics } from './helpLinks';
import { rankHelp } from './matchHelp';

export function termResults(q: string, category = '') {
  return rankHelp(
    q,
    glossary.filter((v) => !category || category === v.category),
    (v) => [v.name, v.aliases, v.meaning, v.category],
  );
}
export function problemResults(q: string) {
  return rankHelp(q, problems, (v) => [v[0], v[4], v[1]]);
}

export function suggestions(
  q: string,
  tab: string,
  filter: string,
  deepLink: string,
) {
  const has = (v: string) => !!q || tab === v;
  const selected =
    Object.hasOwn(helpTopics, deepLink) && q === helpTopics[deepLink];
  const suggestion = helpSuggestion(q)?.[1] || '';
  const recommended = lessons.find((v) => coursePath(v) === suggestion);
  const first =
    askingMeaning(q) || (selected && tab === 'terms')
      ? 'terms'
      : suggestion.startsWith('/work/guide/problems') ||
          (selected && tab === 'problems') ||
          /失败|报错|不见了|怎么办|找不到|没反应|重置|对不上|不让|不了|不行/.test(
            q,
          )
        ? 'problems'
        : tab === 'terms' && !recommended
          ? 'terms'
          : '';
  const actions = has('tasks')
    ? rankHelp(
        q,
        goals.filter((v) => q || !filter || filter === v.needs),
        (v) => [v.name, v.keywords, v.label, v.start],
      )
    : [];
  const issues = has('problems') ? problemResults(q) : [];
  const terms = has('terms') ? termResults(q, q ? '' : filter) : [];
  const courses = recommended
    ? [recommended]
    : q
      ? rankHelp(q, lessons, (v) => [
          v.name,
          goals
            .filter((g) => g.practice === v.id && g.path === v.route)
            .map((g) => g.keywords)
            .join(' '),
          v.task,
          v.destination,
          ...v.steps,
        ])
      : [];
  return { first, actions, issues, terms, courses };
}
