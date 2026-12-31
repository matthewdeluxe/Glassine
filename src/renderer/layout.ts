export type Dir = 'row' | 'col';
export type Node = { pane: number } | { dir: Dir; ratio: number; a: Node; b: Node };
export interface Rect { x: number; y: number; w: number; h: number }
export interface Divider { node: Extract<Node, { dir: Dir }>; rect: Rect }

export const panes = (n: Node): number[] => 'pane' in n ? [n.pane] : [...panes(n.a), ...panes(n.b)];

export function split(n: Node, target: number, dir: Dir, added: number): Node {
  if ('pane' in n) return n.pane === target ? { dir, ratio: 0.5, a: n, b: { pane: added } } : n;
  return { ...n, a: split(n.a, target, dir, added), b: split(n.b, target, dir, added) };
}

export function remove(n: Node, target: number): Node | null {
  if ('pane' in n) return n.pane === target ? null : n;
  const a = remove(n.a, target), b = remove(n.b, target);
  return a && b ? { ...n, a, b } : a ?? b;
}

/** Rectangles as fractions of the tab area. */
export function layout(n: Node, r: Rect = { x: 0, y: 0, w: 1, h: 1 }, rects = new Map<number, Rect>(), dividers: Divider[] = []) {
  if ('pane' in n) rects.set(n.pane, r);
  else {
    const row = n.dir === 'row';
    layout(n.a, row ? { ...r, w: r.w * n.ratio } : { ...r, h: r.h * n.ratio }, rects, dividers);
    layout(n.b, row ? { ...r, x: r.x + r.w * n.ratio, w: r.w * (1 - n.ratio) } : { ...r, y: r.y + r.h * n.ratio, h: r.h * (1 - n.ratio) }, rects, dividers);
    dividers.push({ node: n, rect: r });
  }
  return { rects, dividers };
}

export function neighbor(n: Node, from: number, side: 'left' | 'right' | 'up' | 'down'): number | undefined {
  const { rects } = layout(n);
  const f = rects.get(from);
  if (!f) return;
  const horiz = side === 'left' || side === 'right';
  const eps = 1e-6;
  let best: number | undefined, score = Infinity;
  for (const [id, r] of rects) {
    if (id === from) continue;
    const gap = side === 'left' ? f.x - (r.x + r.w) : side === 'right' ? r.x - (f.x + f.w) : side === 'up' ? f.y - (r.y + r.h) : r.y - (f.y + f.h);
    const overlap = horiz ? Math.min(f.y + f.h, r.y + r.h) - Math.max(f.y, r.y) : Math.min(f.x + f.w, r.x + r.w) - Math.max(f.x, r.x);
    if (gap < -eps || overlap <= eps) continue;
    const s = gap * 10 - overlap;
    if (s < score) { score = s; best = id; }
  }
  return best;
}
