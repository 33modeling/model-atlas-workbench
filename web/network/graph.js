// 구조 그림: 층 상자와 선의 자리를 정하고 캔버스에 그린다. 옮기기, 확대, 고르기, 그림 저장도 여기서 한다.
import { TONES, wordOf } from './words.js';

const FACE = 'system-ui, -apple-system, "Noto Sans KR", sans-serif';
const HEAD = `600 14px ${FACE}`;
const BODY = `12.5px ${FACE}`;
const SMALL = `12px ${FACE}`;
const LINE = 18;
const INK = '#193d46';
const SOFT = '#4d666c';
const RIM = '#b9c9c2';
const ACCENT = '#185f54';

export const shapeText = (shape) => (shape ? (shape.length ? shape.join('×') : '수 하나') : '');
const short = (text, size) => (text.length > size ? `…${text.slice(1 - size)}` : text);

let pen = null;
function width(text, font) {
  pen ??= document.createElement('canvas').getContext('2d');
  pen.font = font;
  return pen.measureText(text).width;
}

function box(node) {
  const [first, ...rest] = node.lines;
  node.width = Math.ceil(Math.max(96, width(first, HEAD) + 30, ...rest.map((line) => width(line, BODY) + 30)));
  node.height = 16 + LINE * node.lines.length;
  return node;
}

/** 층 그림의 상자와 선. 상자마다 종류, 이름, 가중치 모양을 적는다. */
export function flowScene(view, id) {
  const graph = view.graphs[id];
  const nodes = graph.nodes.map((key) => {
    const layer = view.layers[key];
    const { tone, name } = wordOf(layer, view);
    const held = layer.inputs.flatMap((argument) => argument.values.filter(({ tensor }) => tensor !== undefined).map(({ tensor }) => `${argument.name.split('.').slice(-2, -1)[0] ?? argument.name} ${shapeText(view.tensors[tensor].shape)}`));
    const lines = [layer.type, ...(layer.name && layer.name !== layer.type ? [short(layer.name, 30)] : []), ...held.slice(0, held.length > 4 ? 3 : 4), ...(held.length > 4 ? [`외 ${held.length - 3}개`] : [])];
    return box({ key: `n${key}`, layer: key, kind: 'layer', tone, lines, label: `${layer.type}${name ? `, ${name}` : ''}${layer.name ? `, ${layer.name}` : ''}` });
  });
  for (const side of ['inputs', 'outputs']) for (const [index, port] of graph[side].entries()) {
    const shape = shapeText(port.values[0]?.shape);
    nodes.push(box({ key: `${side[0]}${index}`, port: { side, index }, kind: 'port', tone: 'port', lines: [port.name || (side === 'inputs' ? '입력' : '출력'), ...(shape && port.values[0].shape.length ? [shape] : [])], label: `${side === 'inputs' ? '입력' : '출력'} ${port.name} ${shape}` }));
  }
  const known = new Set(nodes.map(({ key }) => key));
  const joined = new Map();
  const keyOf = (end) => (end.node !== undefined ? `n${end.node}` : `${end.port === 'in' ? 'i' : 'o'}${end.index}`);
  for (const edge of graph.edges) {
    const [from, to] = [keyOf(edge.from), keyOf(edge.to)];
    if (!known.has(from) || !known.has(to) || from === to) continue;
    const label = edge.shape?.length ? shapeText(edge.shape) : '';
    const key = `${from}>${to}`;
    if (joined.has(key)) joined.get(key).more += 1;
    else joined.set(key, { from, to, label, more: 0 });
  }
  const edges = [...joined.values()].map(({ from, to, label, more }) => ({ from, to, label: more ? `${label} 외 ${more}개`.trim() : label }));
  // 선이 하나도 닿지 않는 입력과 출력은 그리지 않는다.
  const touched = new Set(edges.flatMap(({ from, to }) => [from, to]));
  return { nodes: nodes.filter(({ kind, key }) => kind === 'layer' || touched.has(key)), edges, tree: false };
}

/** 연결이 적혀 있지 않은 파일의 이름 묶음 */
export function treeScene(view, tree) {
  const nodes = tree.nodes.map((node) => {
    const layer = node.layer === null ? null : view.layers[node.layer];
    const held = layer ? layer.inputs.flatMap((argument) => argument.values.filter(({ tensor }) => tensor !== undefined).map(({ tensor }) => `${argument.name} ${shapeText(view.tensors[tensor].shape)}`)) : [];
    const lines = [`${short(node.name, 34)}${node.repeat > 1 ? `  ×${node.repeat}` : ''}`, ...(layer ? [...held.slice(0, held.length > 4 ? 3 : 4), ...(held.length > 4 ? [`외 ${held.length - 3}개`] : [])] : [`매개변수 ${node.params.toLocaleString('ko-KR')}개`])];
    return box({ key: `t${node.id}`, tree: node.id, layer: node.layer ?? undefined, kind: layer ? 'layer' : 'group', tone: layer ? wordOf(layer, view).tone : 'group', lines, label: `${node.name}${node.repeat > 1 ? ` ${node.repeat}개` : ''}` });
  });
  return { nodes, edges: tree.edges.map(({ from, to }) => ({ from: `t${from}`, to: `t${to}`, label: '' })), tree: true };
}

/** 이름 묶음은 왼쪽에서 오른쪽으로 가지를 펼친다. */
function placeTree(scene) {
  const byKey = new Map(scene.nodes.map((node) => [node.key, node]));
  const children = new Map(scene.nodes.map((node) => [node.key, []]));
  for (const { from, to } of scene.edges) children.get(from).push(byKey.get(to));
  const widths = [];
  const measure = (node, depth) => { widths[depth] = Math.max(widths[depth] ?? 0, node.width); node.depth = depth; for (const child of children.get(node.key)) measure(child, depth + 1); };
  measure(scene.nodes[0], 0);
  const left = widths.map((_, depth) => widths.slice(0, depth).reduce((sum, value) => sum + value + 46, 0));
  let y = 0;
  const place = (node) => {
    const list = children.get(node.key);
    node.x = left[node.depth] + node.width / 2;
    if (!list.length) { node.y = y + node.height / 2; y += node.height + 12; return; }
    const top = y;
    list.forEach(place);
    node.y = (list[0].y + list[list.length - 1].y) / 2;
    // 상자가 가지보다 높으면 아래로 밀어 다음 가지와 겹치지 않게 한다.
    const low = node.y - node.height / 2 - top;
    if (low < 0) node.y -= low;
    y = Math.max(y, node.y + node.height / 2 + 12);
  };
  place(scene.nodes[0]);
  for (const edge of scene.edges) {
    const [from, to] = [byKey.get(edge.from), byKey.get(edge.to)];
    const [x1, x2] = [from.x + from.width / 2, to.x - to.width / 2];
    edge.points = [{ x: x1, y: from.y }, { x: x2 - 23, y: from.y }, { x: x2 - 23, y: to.y }, { x: x2, y: to.y }];
  }
}

/** 층이 아주 많거나 자리 정하기가 오래 걸릴 때 쓰는 빠른 배치: 입력에서 떨어진 순서대로 줄을 세운다. */
function placeRows(scene) {
  const byKey = new Map(scene.nodes.map((node) => [node.key, node]));
  const next = new Map(scene.nodes.map((node) => [node.key, []]));
  const waiting = new Map(scene.nodes.map((node) => [node.key, 0]));
  for (const { from, to } of scene.edges) { next.get(from).push(to); waiting.set(to, waiting.get(to) + 1); }
  const row = new Map(scene.nodes.map((node) => [node.key, 0]));
  const queue = [...waiting].filter(([, count]) => !count).map(([key]) => key);
  for (let at = 0; at < queue.length; at += 1) for (const key of next.get(queue[at])) {
    row.set(key, Math.max(row.get(key), row.get(queue[at]) + 1));
    waiting.set(key, waiting.get(key) - 1);
    if (!waiting.get(key)) queue.push(key);
  }
  const rows = [];
  for (const node of scene.nodes) (rows[row.get(node.key)] ??= []).push(node);
  let y = 0;
  for (const line of rows) {
    if (!line) continue;
    let x = -line.reduce((sum, node) => sum + node.width + 20, -20) / 2;
    const height = Math.max(...line.map((node) => node.height));
    for (const node of line) { node.x = x + node.width / 2; node.y = y + height / 2; x += node.width + 20; }
    y += height + 46;
  }
  for (const edge of scene.edges) {
    const [from, to] = [byKey.get(edge.from), byKey.get(edge.to)];
    const [y1, y2] = [from.y + from.height / 2, to.y - to.height / 2];
    edge.points = [{ x: from.x, y: y1 }, { x: from.x, y: y1 + 18 }, { x: to.x, y: y2 - 18 }, { x: to.x, y: y2 }];
    edge.x = undefined;
  }
}

/** 상자의 자리를 정한다. ask(nodes, edges, options)는 워커에서 dagre를 돌린다. */
export async function place(scene, ask) {
  if (!scene.nodes.length) return scene;
  if (scene.tree) placeTree(scene);
  else {
    const labelled = scene.edges.length < 1500;
    const result = scene.nodes.length > 6000 ? null : await ask(
      scene.nodes.map(({ key, width: w, height }) => ({ v: key, width: w, height })),
      scene.edges.map(({ from, to, label }) => ({ v: from, w: to, minlen: 1, weight: 1, width: labelled && label ? width(label, SMALL) + 8 : 0, height: labelled && label ? 16 : 0, labeloffset: 8, labelpos: 'r' })),
      { nodesep: 24, ranksep: 26, ...(scene.nodes.length > 3000 ? { ranker: 'longest-path' } : {}) },
    );
    if (result) {
      const nodes = new Map(result.nodes.map((node) => [node.v, node]));
      for (const node of scene.nodes) { const { x, y } = nodes.get(node.key); node.x = x; node.y = y; }
      const edges = new Map(result.edges.map((edge) => [`${edge.v}>${edge.w}`, edge]));
      for (const edge of scene.edges) { const { points, x, y } = edges.get(`${edge.from}>${edge.to}`); edge.points = points; edge.x = labelled ? x : undefined; edge.y = y; }
    } else placeRows(scene);
  }
  let [x1, y1, x2, y2] = [Infinity, Infinity, -Infinity, -Infinity];
  const spread = (left, top, right, low) => { x1 = Math.min(x1, left); y1 = Math.min(y1, top); x2 = Math.max(x2, right); y2 = Math.max(y2, low); };
  for (const { x, y, width: w, height } of scene.nodes) spread(x - w / 2, y - height / 2, x + w / 2, y + height / 2);
  for (const { points, x, y, label } of scene.edges) {
    for (const point of points) spread(point.x, point.y, point.x, point.y);
    if (x !== undefined && label) spread(x - width(label, SMALL) / 2, y - 8, x + width(label, SMALL) / 2, y + 8);
  }
  scene.bounds = { x: x1 - 16, y: y1 - 16, width: x2 - x1 + 32, height: y2 - y1 + 32 };
  return scene;
}

function trace(path, points) {
  path.moveTo(points[0].x, points[0].y);
  for (let index = 1; index < points.length - 1; index += 1) {
    const point = points[index];
    const next = points[index + 1];
    const last = index === points.length - 2;
    path.quadraticCurveTo(point.x, point.y, last ? next.x : (point.x + next.x) / 2, last ? next.y : (point.y + next.y) / 2);
  }
  if (points.length === 2) path.lineTo(points[1].x, points[1].y);
}

const arrow = (points) => {
  const end = points[points.length - 1];
  let from = points[points.length - 2];
  if (Math.hypot(end.x - from.x, end.y - from.y) < 0.5 && points.length > 2) from = points[points.length - 3];
  const angle = Math.atan2(end.y - from.y, end.x - from.x);
  return [-0.45, 0.45].map((turn) => ({ x: end.x - 9 * Math.cos(angle + turn), y: end.y - 9 * Math.sin(angle + turn) }));
};

/** 한 장면을 그린다. 화면과 PNG 저장이 함께 쓴다. */
function paint(ctx, scene, { scale, area, selected, near, detail }) {
  const inside = (left, top, right, low) => right >= area.x && left <= area.x + area.width && low >= area.y && top <= area.y + area.height;
  ctx.lineJoin = 'round';
  for (const bright of [false, true]) {
    ctx.strokeStyle = bright ? ACCENT : '#8fa39c';
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = bright ? 2.4 : 1.3;
    for (const edge of scene.edges) {
      if ((selected !== null && (edge.from === selected || edge.to === selected)) !== bright) continue;
      const xs = edge.points.map(({ x }) => x);
      const ys = edge.points.map(({ y }) => y);
      if (!inside(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys))) continue;
      ctx.beginPath();
      trace(ctx, edge.points);
      ctx.stroke();
      if (!scene.tree && detail > 0) {
        const end = edge.points[edge.points.length - 1];
        const [a, b] = arrow(edge.points);
        ctx.beginPath();
        ctx.moveTo(end.x, end.y); ctx.lineTo(a.x, a.y); ctx.lineTo(b.x, b.y);
        ctx.fill();
      }
      if (edge.label && edge.x !== undefined && detail > 1) {
        ctx.font = SMALL;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const before = ctx.fillStyle;
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#fbfdfc';
        ctx.strokeText(edge.label, edge.x, edge.y);
        ctx.fillStyle = bright ? ACCENT : SOFT;
        ctx.fillText(edge.label, edge.x, edge.y);
        ctx.fillStyle = before;
        ctx.strokeStyle = before;
        ctx.lineWidth = bright ? 2.4 : 1.3;
      }
    }
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const node of scene.nodes) {
    const left = node.x - node.width / 2;
    const top = node.y - node.height / 2;
    if (!inside(left, top, left + node.width, top + node.height)) continue;
    const picked = node.key === selected;
    const round = node.kind === 'port' ? node.height / 2 : 7;
    ctx.beginPath();
    ctx.roundRect(left, top, node.width, node.height, round);
    ctx.fillStyle = node.kind === 'port' ? '#e6f1ed' : node.kind === 'group' ? '#f1f5f3' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = picked ? ACCENT : near?.has(node.key) ? '#4f8d80' : RIM;
    ctx.lineWidth = picked ? 3 : near?.has(node.key) ? 2 : 1.2;
    ctx.stroke();
    if (node.kind === 'layer') {
      ctx.save();
      ctx.clip();
      ctx.fillStyle = TONES[node.tone].color;
      ctx.fillRect(left, top, 6, node.height);
      ctx.restore();
    }
    if (detail > 0) for (const [index, line] of node.lines.entries()) {
      ctx.font = index ? BODY : HEAD;
      ctx.fillStyle = index ? SOFT : INK;
      const x = node.kind === 'port' ? node.x - Math.min(node.width - 20, ctx.measureText(line).width) / 2 : left + 16;
      ctx.fillText(line, x, top + 8 + LINE * (index + 0.5));
      if (detail < 2) break;
    }
  }
}

const escape = (text) => String(text).replace(/[&<>"]/g, (mark) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[mark]);

/** 그림을 SVG 글로 만든다. 다른 편집기에서 크기를 바꿔도 흐려지지 않는다. */
export function toSvg(scene, title) {
  const { x, y, width: w, height } = scene.bounds;
  const at = (value) => Number(value.toFixed(1));
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${at(x)} ${at(y)} ${at(w)} ${at(height)}" width="${at(w)}" height="${at(height)}" font-family="system-ui, sans-serif"><title>${escape(title)}</title><rect x="${at(x)}" y="${at(y)}" width="${at(w)}" height="${at(height)}" fill="#fbfdfc"/>`];
  for (const edge of scene.edges) {
    const line = { text: '', moveTo(a, b) { this.text += `M${at(a)} ${at(b)}`; }, lineTo(a, b) { this.text += `L${at(a)} ${at(b)}`; }, quadraticCurveTo(a, b, c, d) { this.text += `Q${at(a)} ${at(b)} ${at(c)} ${at(d)}`; } };
    trace(line, edge.points);
    parts.push(`<path d="${line.text}" fill="none" stroke="#8fa39c" stroke-width="1.3"/>`);
    if (!scene.tree) { const end = edge.points[edge.points.length - 1]; const [a, b] = arrow(edge.points); parts.push(`<path d="M${at(end.x)} ${at(end.y)}L${at(a.x)} ${at(a.y)}L${at(b.x)} ${at(b.y)}Z" fill="#8fa39c"/>`); }
    if (edge.label && edge.x !== undefined) parts.push(`<text x="${at(edge.x)}" y="${at(edge.y + 4)}" text-anchor="middle" font-size="12" fill="${SOFT}" stroke="#fbfdfc" stroke-width="4" paint-order="stroke">${escape(edge.label)}</text>`);
  }
  for (const node of scene.nodes) {
    const [left, top] = [node.x - node.width / 2, node.y - node.height / 2];
    parts.push(`<rect x="${at(left)}" y="${at(top)}" width="${node.width}" height="${node.height}" rx="${node.kind === 'port' ? node.height / 2 : 7}" fill="${node.kind === 'port' ? '#e6f1ed' : node.kind === 'group' ? '#f1f5f3' : '#ffffff'}" stroke="${RIM}" stroke-width="1.2"/>`);
    if (node.kind === 'layer') parts.push(`<path d="M${at(left + 6)} ${at(top + 0.6)}V${at(top + node.height - 0.6)}H${at(left + 7)}Q${at(left + 0.6)} ${at(top + node.height - 0.6)} ${at(left + 0.6)} ${at(top + node.height - 7)}V${at(top + 7)}Q${at(left + 0.6)} ${at(top + 0.6)} ${at(left + 7)} ${at(top + 0.6)}Z" fill="${TONES[node.tone].color}"/>`);
    node.lines.forEach((line, index) => parts.push(`<text x="${at(node.kind === 'port' ? node.x : left + 16)}" y="${at(top + 8 + LINE * (index + 0.5) + 4.5)}"${node.kind === 'port' ? ' text-anchor="middle"' : ''} font-size="${index ? 12.5 : 14}"${index ? '' : ' font-weight="600"'} fill="${index ? SOFT : INK}">${escape(line)}</text>`));
  }
  parts.push('</svg>');
  return parts.join('\n');
}

/** 그림을 PNG로 만든다. 너무 크면 줄이고 줄인 비율을 함께 돌려준다. */
export async function toPng(scene) {
  const { x, y, width: w, height } = scene.bounds;
  const scale = Math.min(2, 12000 / Math.max(w, height), Math.sqrt(6e7 / (w * height)));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fbfdfc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, -x * scale, -y * scale);
  paint(ctx, scene, { scale, area: scene.bounds, selected: null, near: null, detail: 2 });
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/png'); });
  return { blob, scale };
}

/** 캔버스 위의 그림. 끌어서 옮기고, 두 손가락이나 Ctrl+휠로 키운다. */
export class Drawing {
  constructor(canvas, { onSelect, onChange }) {
    this.canvas = canvas;
    this.onSelect = onSelect;
    this.onChange = onChange;
    this.scene = null;
    this.selected = null;
    this.near = new Set();
    this.scale = 1;
    this.x = 0;
    this.y = 0;
    this.wide = false;
    this.pointers = new Map();
    this.listen();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  show(scene) {
    this.scene = scene;
    this.byKey = new Map(scene.nodes.map((node) => [node.key, node]));
    this.selected = null;
    this.near = new Set();
    this.size();
    this.start();
  }

  size() {
    const { clientWidth, clientHeight } = this.canvas;
    const ratio = Math.min(3, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(clientWidth * ratio);
    this.canvas.height = Math.round(clientHeight * ratio);
    this.ratio = ratio;
  }

  resize() {
    if (!this.canvas.clientWidth || !this.scene) return;
    const before = this.canvas.width / (this.ratio || 1);
    this.size();
    this.x += (this.canvas.clientWidth - before) / 2;
    this.request();
  }

  get least() { return Math.min(0.05, this.fitting() * 0.8); }

  fitting() {
    const { width: w, height } = this.scene.bounds;
    return Math.min(this.canvas.clientWidth / w, this.canvas.clientHeight / height);
  }

  /** 처음에는 글자가 읽히는 크기로 맨 위(이름 묶음은 왼쪽)부터 보인다. */
  start() {
    const whole = this.fitting();
    const { x, y, width: w, height } = this.scene.bounds;
    this.scale = Math.min(1, Math.max(whole, Math.min(0.8, this.canvas.clientWidth / w)));
    this.scale = Math.max(this.scale, Math.min(0.62, 1));
    if (whole >= 0.62) this.scale = Math.min(1.1, whole);
    const first = this.scene.tree ? this.scene.nodes[0] : this.scene.nodes.reduce((best, node) => (node.y - node.height / 2 < best.y - best.height / 2 ? node : best));
    this.x = w * this.scale <= this.canvas.clientWidth ? (this.canvas.clientWidth - w * this.scale) / 2 - x * this.scale : this.scene.tree ? 12 - x * this.scale : this.canvas.clientWidth / 2 - first.x * this.scale;
    this.y = height * this.scale <= this.canvas.clientHeight ? (this.canvas.clientHeight - height * this.scale) / 2 - y * this.scale : this.scene.tree ? this.canvas.clientHeight / 2 - first.y * this.scale : 8 - y * this.scale;
    this.request();
  }

  fit() {
    const { x, y, width: w, height } = this.scene.bounds;
    this.scale = Math.min(1.4, this.fitting());
    this.x = (this.canvas.clientWidth - w * this.scale) / 2 - x * this.scale;
    this.y = (this.canvas.clientHeight - height * this.scale) / 2 - y * this.scale;
    this.request();
  }

  zoom(factor, x = this.canvas.clientWidth / 2, y = this.canvas.clientHeight / 2) {
    if (!this.scene) return;
    const scale = Math.min(3, Math.max(this.least, this.scale * factor));
    this.x = x - ((x - this.x) * scale) / this.scale;
    this.y = y - ((y - this.y) * scale) / this.scale;
    this.scale = scale;
    this.request();
  }

  move(x, y) {
    // 그림이 화면 밖으로 다 나가지 않게 한다.
    const { x: left, y: top, width: w, height } = this.scene.bounds;
    const keep = 60;
    this.x = Math.min(this.canvas.clientWidth - keep - left * this.scale, Math.max(keep - (left + w) * this.scale, this.x + x));
    this.y = Math.min(this.canvas.clientHeight - keep - top * this.scale, Math.max(keep - (top + height) * this.scale, this.y + y));
    this.request();
  }

  request() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); });
  }

  draw() {
    if (!this.scene || !this.canvas.width) return;
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fbfdfc';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const scale = this.scale * this.ratio;
    ctx.setTransform(scale, 0, 0, scale, this.x * this.ratio, this.y * this.ratio);
    const area = { x: -this.x / this.scale, y: -this.y / this.scale, width: this.canvas.clientWidth / this.scale, height: this.canvas.clientHeight / this.scale };
    paint(ctx, this.scene, { scale: this.scale, area, selected: this.selected, near: this.near, detail: this.scale > 0.42 ? 2 : this.scale > 0.2 ? 1 : 0 });
    this.onChange?.(this.scale);
  }

  at(event) {
    const bounds = this.canvas.getBoundingClientRect();
    const [x, y] = [event.clientX - bounds.left, event.clientY - bounds.top];
    const [px, py] = [(x - this.x) / this.scale, (y - this.y) / this.scale];
    const slack = event.pointerType === 'touch' ? 6 / this.scale : 0;
    return this.scene?.nodes.find((node) => Math.abs(px - node.x) <= node.width / 2 + slack && Math.abs(py - node.y) <= node.height / 2 + slack) ?? null;
  }

  select(key, { reveal = false, quiet = false } = {}) {
    this.selected = this.byKey?.has(key) ? key : null;
    this.near = new Set(this.selected ? this.scene.edges.flatMap(({ from, to }) => (from === key ? [to] : to === key ? [from] : [])) : []);
    if (reveal && this.selected) {
      const node = this.byKey.get(key);
      if (this.scale < 0.55) this.scale = 0.8;
      const [left, top] = [(node.x - node.width / 2) * this.scale + this.x, (node.y - node.height / 2) * this.scale + this.y];
      const [right, low] = [left + node.width * this.scale, top + node.height * this.scale];
      if (left < 8 || right > this.canvas.clientWidth - 8 || top < 8 || low > this.canvas.clientHeight - 8) {
        this.x = this.canvas.clientWidth / 2 - node.x * this.scale;
        this.y = this.canvas.clientHeight / 2 - node.y * this.scale;
      }
    }
    this.request();
    if (!quiet) this.onSelect?.(this.selected ? this.byKey.get(key) : null);
  }

  /** 화살표 키: 그 방향에서 가장 가까운 상자로 옮긴다. */
  step(dx, dy) {
    if (!this.scene?.nodes.length) return;
    const from = this.byKey.get(this.selected);
    if (!from) { this.select(this.scene.nodes[0].key, { reveal: true }); return; }
    const linked = new Set(this.scene.edges.flatMap(({ from: a, to: b }) => (a === from.key ? [b] : b === from.key ? [a] : [])));
    let best = null;
    let least = Infinity;
    for (const node of this.scene.nodes) {
      const [x, y] = [node.x - from.x, node.y - from.y];
      const ahead = x * dx + y * dy;
      if (node === from || ahead <= 1) continue;
      const away = Math.abs(x * dy) + Math.abs(y * dx);
      const cost = (ahead + away * 2) * (linked.has(node.key) ? 0.2 : 1);
      if (cost < least) { least = cost; best = node; }
    }
    if (best) this.select(best.key, { reveal: true });
  }

  listen() {
    const { canvas, pointers } = this;
    let moved = false;
    let gap = 0;
    canvas.addEventListener('pointerdown', (event) => {
      if (!this.scene || (event.pointerType === 'mouse' && event.button !== 0)) return;
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY });
      if (pointers.size === 1) moved = false;
      gap = 0;
    });
    canvas.addEventListener('pointermove', (event) => {
      const held = pointers.get(event.pointerId);
      if (!held) { if (event.pointerType === 'mouse' && this.scene) canvas.style.cursor = this.at(event) ? 'pointer' : 'grab'; return; }
      const [dx, dy] = [event.clientX - held.x, event.clientY - held.y];
      held.x = event.clientX;
      held.y = event.clientY;
      if (Math.hypot(held.x - held.startX, held.y - held.startY) > 5) moved = true;
      if (pointers.size === 1 && moved) { canvas.style.cursor = 'grabbing'; this.move(dx, dy); }
      if (pointers.size === 2) {
        moved = true;
        const [a, b] = [...pointers.values()];
        const wide = Math.hypot(a.x - b.x, a.y - b.y);
        const bounds = canvas.getBoundingClientRect();
        this.move(dx / 2, dy / 2);
        if (gap) this.zoom(wide / gap, (a.x + b.x) / 2 - bounds.left, (a.y + b.y) / 2 - bounds.top);
        gap = wide;
      }
    });
    const release = (event) => {
      if (!pointers.delete(event.pointerId)) return;
      gap = 0;
      canvas.style.cursor = '';
      if (event.type === 'pointerup' && !moved && !pointers.size) { const node = this.at(event); this.select(node?.key ?? null); }
    };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('wheel', (event) => {
      if (!this.scene || !(event.ctrlKey || event.metaKey || this.wide)) return;
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) { const bounds = canvas.getBoundingClientRect(); this.zoom(Math.exp(-event.deltaY * (event.deltaMode ? 0.05 : 0.0025)), event.clientX - bounds.left, event.clientY - bounds.top); } else this.move(-event.deltaX, -event.deltaY);
    }, { passive: false });
    canvas.addEventListener('keydown', (event) => {
      if (!this.scene || event.ctrlKey || event.metaKey || event.altKey) return;
      const moves = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
      if (moves[event.key]) this.step(...moves[event.key]);
      else if (event.key === '+' || event.key === '=') this.zoom(1.25);
      else if (event.key === '-') this.zoom(0.8);
      else if (event.key === '0') this.fit();
      else if (event.key === 'Escape' && this.selected) this.select(null);
      else return;
      event.preventDefault();
    });
  }
}
