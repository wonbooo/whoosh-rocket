export function tableName(title: string, names: string[]) {
  const list = new Set(names.map((v) => v.trim()));
  const base = title.trim().slice(0, 72) || '团队配置';
  let value = base,
    n = 1;
  while (list.has(value)) value = base + ' ' + ++n;
  return value;
}
