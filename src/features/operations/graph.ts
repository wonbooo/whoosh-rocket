import { key } from '../insights/lines';
import { type Row, sku } from './model';
import { relationGraph, supplierId, type Node } from './trade';

// 一页内三列都容纳得下才收进该分录。每条路径由同一条已确认的交易生成。
export function graphPages(rows: Row[], limit = 8) {
  const pages: Row[][] = [];
  let page: Row[] = [],
    a = new Set<string>(),
    b = new Set<string>(),
    c = new Set<string>();
  for (const r of rows) {
    const v = supplierId(r),
      m = sku(r),
      p = key(r.org, r.fid);
    if (
      (!a.has(v) && a.size >= limit) ||
      (!b.has(m) && b.size >= limit) ||
      (!c.has(p) && c.size >= limit)
    ) {
      pages.push(page);
      page = [];
      a = new Set();
      b = new Set();
      c = new Set();
    }
    page.push(r);
    a.add(v);
    b.add(m);
    c.add(p);
  }
  if (page.length) pages.push(page);
  return pages;
}
export function layoutGraph(rows: Row[]) {
  const graph = relationGraph(rows);
  const order = ['供应商', '物料', '订单'];
  const xs = [22, 347, 672],
    width = 226,
    height = 46;
  const cols = order.map((type) =>
    Array.from(graph.nodes.values()).filter((n) => n.kind === type),
  );
  const H = Math.max(270, 70 + Math.max(...cols.map((c) => c.length)) * 59);
  const pos = new Map<string, { x: number; y: number; node: Node }>();
  const ref = (n: Node) =>
    Array.from(n.neighbors).reduce((s, k) => s + (pos.get(k)?.y ?? 0), 0) /
    Math.max(1, [...n.neighbors].filter((k) => pos.has(k)).length);
  for (const [i, nodes] of cols.entries()) {
    nodes.sort(
      (a, b) =>
        ref(a) - ref(b) ||
        b.rows.length - a.rows.length ||
        a.name.localeCompare(b.name, 'zh'),
    );
    const step = Math.min(108, (H - 56) / Math.max(1, nodes.length));
    nodes.forEach((node, j) =>
      pos.set(node.id, {
        node,
        x: xs[i],
        y: (H + 38) / 2 + step * (j - (nodes.length - 1) / 2) - height / 2,
      }),
    );
  }
  const paths = Array.from(graph.edges.values(), (edge) => {
    const a = pos.get(edge.from)!,
      b = pos.get(edge.to)!;
    const x = a.x + width,
      y = a.y + height / 2,
      z = b.x,
      h = b.y + height / 2;
    const middle = (x + z) / 2;
    return {
      edge,
      d:
        'M ' +
        x +
        ',' +
        y +
        ' C ' +
        middle +
        ',' +
        y +
        ' ' +
        middle +
        ',' +
        h +
        ' ' +
        z +
        ',' +
        h,
    };
  });
  return { graph, cols, H, width, height, pos, paths, xs };
}
