/**
 * A line of maths written the way a scientific calculator takes it: pressing
 * "fraction" drops in a fraction with two empty boxes, the cursor sits in the
 * first, and the arrows walk from box to box and out the other side.
 *
 * The line is a small tree: a row of items, where an item is either a plain
 * token ("7", "x", "+", "sin(") or a template with rows of its own. Everything
 * here is plain data and pure functions, so it can be tested without a screen;
 * MathField.tsx draws it.
 */
export type Kind = 'frac' | 'pow' | 'sqrt' | 'ddx' | 'int' | 'defint' | 'lim' | 'abs';

export interface Tpl {
  kind: Kind;
  slots: Row[];
  /** The variable of d/dx, ∫ … dx and lim x→. */
  v?: string;
}
export type Item = string | Tpl;
export type Row = Item[];

/** Where the cursor is: [item, slot, item, slot, …] down to a row, then a position in that row. */
export interface Cursor {
  path: number[];
  pos: number;
}

export interface Field {
  row: Row;
  cur: Cursor;
}

export const SLOTS: Record<Kind, number> = { frac: 2, pow: 1, sqrt: 1, ddx: 1, int: 1, defint: 3, lim: 2, abs: 1 };

export const empty = (): Field => ({ row: [], cur: { path: [], pos: 0 } });

const isTpl = (i: Item | undefined): i is Tpl => typeof i === 'object' && i !== null;

function rowAt(row: Row, path: number[]): Row {
  let r = row;
  for (let i = 0; i < path.length; i += 2) r = (r[path[i]] as Tpl).slots[path[i + 1]];
  return r;
}

/** A copy of the tree with the row at `path` replaced. */
function withRow(row: Row, path: number[], next: Row): Row {
  if (path.length === 0) return next;
  const [at, slot, ...rest] = path;
  const tpl = row[at] as Tpl;
  const slots = tpl.slots.map((s, i) => (i === slot ? withRow(s, rest, next) : s));
  return row.map((it, i) => (i === at ? { ...tpl, slots } : it));
}

const blank = (t: Tpl): boolean => t.slots.every((s) => s.length === 0);

/** Type a token at the cursor. */
export function insert(f: Field, token: string): Field {
  const r = rowAt(f.row, f.cur.path);
  const next = [...r.slice(0, f.cur.pos), token, ...r.slice(f.cur.pos)];
  return { row: withRow(f.row, f.cur.path, next), cur: { path: f.cur.path, pos: f.cur.pos + 1 } };
}

/** Type several plain characters, one token each ("12" → "1", "2"). */
export function insertText(f: Field, text: string): Field {
  let out = f;
  for (const ch of text) out = insert(out, ch);
  return out;
}

/** Where the "(" that closes at `close` was opened ("(" or a function such as "sin("), or -1. */
function openerOf(r: Row, close: number): number {
  let depth = 0;
  for (let i = close; i >= 0; i--) {
    const it = r[i];
    if (it === ')') depth++;
    else if (typeof it === 'string' && it.endsWith('(') && --depth === 0) return i;
  }
  return -1;
}

/** Where the term that ends at `pos` starts: back over numbers, letters, powers, roots, brackets and functions, up to a sign. */
function termStart(r: Row, pos: number): number {
  let from = pos;
  while (from > 0) {
    const it = r[from - 1];
    if (isTpl(it) || /^(?:[0-9.]|\p{L}|pi|inf)$/u.test(it)) from--;
    else if (it === ')') {
      const open = openerOf(r, from - 1);
      if (open < 0) break;
      from = open;
    } else break;
  }
  return from;
}

/**
 * Drop in a template and put the cursor in its first box.
 * A fraction takes the whole term just before the cursor as its top, the way a calculator does: 3, x², (x + 1),
 * sin(x) or 2π, then fraction, gives that term over an empty box.
 */
export function template(f: Field, kind: Kind, v?: string): Field {
  const r = rowAt(f.row, f.cur.path);
  const pos = f.cur.pos;
  const tpl: Tpl = { kind, slots: Array.from({ length: SLOTS[kind] }, () => [] as Row), v };
  let from = pos;
  if (kind === 'frac') {
    from = termStart(r, pos);
    tpl.slots[0] = r.slice(from, pos);
  }
  const next = [...r.slice(0, from), tpl, ...r.slice(pos)];
  const first = kind === 'frac' && tpl.slots[0].length ? 1 : order(tpl)[0];
  return { row: withRow(f.row, f.cur.path, next), cur: { path: [...f.cur.path, from, first], pos: 0 } };
}

/** Backspace. Returns the same field when there is nothing left to delete. */
export function del(f: Field): Field {
  const { path, pos } = f.cur;
  const r = rowAt(f.row, path);
  if (pos > 0) {
    const prev = r[pos - 1];
    // step into a filled template rather than wiping it in one press
    if (isTpl(prev) && !blank(prev)) {
      let slot = prev.slots.length - 1;
      while (slot > 0 && prev.slots[slot].length === 0) slot--;
      return { row: f.row, cur: { path: [...path, pos - 1, slot], pos: prev.slots[slot].length } };
    }
    return { row: withRow(f.row, path, [...r.slice(0, pos - 1), ...r.slice(pos)]), cur: { path, pos: pos - 1 } };
  }
  if (path.length === 0) return f;
  // at the start of a box: an empty template goes; otherwise step back to the box before, or out
  const parentPath = path.slice(0, -2);
  const at = path[path.length - 2];
  const slot = path[path.length - 1];
  const parent = rowAt(f.row, parentPath);
  const tpl = parent[at] as Tpl;
  if (blank(tpl)) return { row: withRow(f.row, parentPath, [...parent.slice(0, at), ...parent.slice(at + 1)]), cur: { path: parentPath, pos: at } };
  if (slot > 0) return { row: f.row, cur: { path: [...parentPath, at, slot - 1], pos: tpl.slots[slot - 1].length } };
  // first box of a fraction that still has content: dissolve it back into the row
  const flat = tpl.slots.flat();
  return { row: withRow(f.row, parentPath, [...parent.slice(0, at), ...flat, ...parent.slice(at + 1)]), cur: { path: parentPath, pos: at } };
}

/** The order boxes are visited in: a definite integral takes its body first, then the lower and upper limits. */
const ORDER: Partial<Record<Kind, number[]>> = { defint: [2, 0, 1] };
const order = (t: Tpl): number[] => ORDER[t.kind] ?? t.slots.map((_, i) => i);

/** Move one step left or right, into and out of boxes. */
export function move(f: Field, d: -1 | 1): Field {
  const { path, pos } = f.cur;
  const r = rowAt(f.row, path);
  if (d === 1) {
    if (pos < r.length) {
      const it = r[pos];
      if (isTpl(it)) return { row: f.row, cur: { path: [...path, pos, order(it)[0]], pos: 0 } };
      return { row: f.row, cur: { path, pos: pos + 1 } };
    }
    if (path.length === 0) return f;
    const parentPath = path.slice(0, -2);
    const at = path[path.length - 2];
    const tpl = rowAt(f.row, parentPath)[at] as Tpl;
    const seq = order(tpl);
    const i = seq.indexOf(path[path.length - 1]);
    if (i < seq.length - 1) return { row: f.row, cur: { path: [...parentPath, at, seq[i + 1]], pos: 0 } };
    return { row: f.row, cur: { path: parentPath, pos: at + 1 } };
  }
  if (pos > 0) {
    const it = r[pos - 1];
    if (isTpl(it)) {
      const seq = order(it);
      const slot = seq[seq.length - 1];
      return { row: f.row, cur: { path: [...path, pos - 1, slot], pos: it.slots[slot].length } };
    }
    return { row: f.row, cur: { path, pos: pos - 1 } };
  }
  if (path.length === 0) return f;
  const parentPath = path.slice(0, -2);
  const at = path[path.length - 2];
  const tpl = rowAt(f.row, parentPath)[at] as Tpl;
  const seq = order(tpl);
  const i = seq.indexOf(path[path.length - 1]);
  if (i > 0) return { row: f.row, cur: { path: [...parentPath, at, seq[i - 1]], pos: tpl.slots[seq[i - 1]].length } };
  return { row: f.row, cur: { path: parentPath, pos: at } };
}

/** Put the cursor at a place that was tapped. */
export const place = (f: Field, path: number[], pos: number): Field => ({ row: f.row, cur: { path, pos: Math.max(0, Math.min(rowAt(f.row, path).length, pos)) } });

const simple = (s: string): boolean => /^-?[0-9a-zA-Z.]+$/.test(s);

/** The line as text the checker reads: (a)/(b), ^(n), sqrt(…), d/dx(…), ∫ … dx, ∫[a, b] … dx, lim x→a (…). */
export function toText(row: Row): string {
  let out = '';
  for (const it of row) {
    if (!isTpl(it)) {
      out += it;
      continue;
    }
    const s = it.slots.map(toText);
    const v = it.v ?? 'x';
    switch (it.kind) {
      case 'frac':
        out += `(${s[0]})/(${s[1]})`;
        break;
      case 'pow':
        out += simple(s[0]) && !s[0].startsWith('-') && s[0].length === 1 ? `^${s[0]}` : `^(${s[0]})`;
        break;
      case 'sqrt':
        out += `sqrt(${s[0]})`;
        break;
      case 'abs':
        out += `abs(${s[0]})`;
        break;
      case 'ddx':
        out += `d/d${v}(${s[0]})`;
        break;
      case 'int':
        out += `∫ (${s[0]}) d${v}`;
        break;
      case 'defint':
        out += `∫[${s[0]}, ${s[1]}] (${s[2]}) d${v}`;
        break;
      case 'lim':
        out += `lim ${v}→${s[0]} (${s[1]})`;
        break;
    }
  }
  return out;
}

/** True when some box has been left empty. */
export function hasGap(row: Row): boolean {
  return row.some((it) => isTpl(it) && it.slots.some((s) => s.length === 0 || hasGap(s)));
}

/** The index of the bracket that closes the one at `open`, or -1. */
function closerOf(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === '(' || s[i] === '[') depth++;
    else if ((s[i] === ')' || s[i] === ']') && --depth === 0) return i;
  }
  return -1;
}

/** The first place `what` stands in `s` outside every bracket, or -1. */
function outside(s: string, what: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (depth === 0 && s.startsWith(what, i)) return i;
    if (s[i] === '(' || s[i] === '[') depth++;
    else if (s[i] === ')' || s[i] === ']') depth--;
  }
  return -1;
}

const WORDS = /^(sin\(|cos\(|tan\(|ln\(|log\(|no solution|all real numbers| or |pi|inf|DNE|<=|>=)/;

/** If a template is written at the start of `s`, the template and how many characters it took. The forms are those of toText. */
function readTpl(s: string): [Tpl, number] | null {
  /** The inside of the bracket at `open`, as a row, and where the text carries on after it. */
  const inside = (open: number): [Row, number] | null => {
    const close = s[open] === '(' ? closerOf(s, open) : -1;
    return close < 0 ? null : [toRow(s.slice(open + 1, close)), close + 1];
  };
  /** The "dx" that ends an integral, right after its bracket. */
  const dv = (at: number): string | null => /^ d([a-zA-Z])/.exec(s.slice(at))?.[1] ?? null;

  if (s[0] === '(') {
    const top = inside(0);
    if (!top || s[top[1]] !== '/') return null;
    const bottom = inside(top[1] + 1);
    return bottom && [{ kind: 'frac', slots: [top[0], bottom[0]] }, bottom[1]];
  }
  if (s[0] === '^') {
    const up = inside(1);
    if (up) return [{ kind: 'pow', slots: [up[0]] }, up[1]];
    return /^[0-9a-zA-Z]$/.test(s[1] ?? '') ? [{ kind: 'pow', slots: [[s[1]]] }, 2] : null;
  }
  const fn = /^(sqrt|abs)\(/.exec(s);
  if (fn) {
    const body = inside(fn[0].length - 1);
    return body && [{ kind: fn[1] as Kind, slots: [body[0]] }, body[1]];
  }
  const d = /^d\/d([a-zA-Z])\(/.exec(s);
  if (d) {
    const body = inside(d[0].length - 1);
    return body && [{ kind: 'ddx', slots: [body[0]], v: d[1] }, body[1]];
  }
  if (s.startsWith('∫ (')) {
    const body = inside(2);
    const v = body && dv(body[1]);
    return body && v ? [{ kind: 'int', slots: [body[0]], v }, body[1] + 3] : null;
  }
  if (s.startsWith('∫[')) {
    const end = closerOf(s, 1);
    const limits = end < 0 ? '' : s.slice(2, end);
    const comma = outside(limits, ', ');
    const body = comma >= 0 && s[end + 1] === ' ' ? inside(end + 2) : null;
    const v = body && dv(body[1]);
    return body && v ? [{ kind: 'defint', slots: [toRow(limits.slice(0, comma)), toRow(limits.slice(comma + 2)), body[0]], v }, body[1] + 3] : null;
  }
  const lim = /^lim ([a-zA-Z])→/.exec(s);
  if (lim) {
    const rest = s.slice(lim[0].length);
    const gap = outside(rest, ' (');
    const body = gap < 0 ? null : inside(lim[0].length + gap + 1);
    return body && [{ kind: 'lim', slots: [toRow(rest.slice(0, gap)), body[0]], v: lim[1] }, body[1]];
  }
  return null;
}

function toRow(text: string): Row {
  const row: Row = [];
  let rest = text;
  while (rest) {
    const tpl = readTpl(rest);
    const tok = tpl ? '' : WORDS.exec(rest)?.[0] ?? rest[0];
    row.push(tpl ? tpl[0] : tok);
    rest = rest.slice(tpl ? tpl[1] : tok.length);
  }
  return row;
}

/** A line as text (a previous line pulled back for editing) with its boxes: fractions, powers, roots and the rest. */
export function fromText(text: string): Field {
  let row = toRow(text);
  // whatever cannot be put back exactly as it was stays plain characters
  if (toText(row) !== text) row = [...text];
  return { row, cur: { path: [], pos: row.length } };
}
