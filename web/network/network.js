// 신경망 모델 화면: 파일을 열어 요약, 구조 그림, 층의 모양과 값, 견주기, 과제를 보인다.
import { ACCEPT, nameTree } from './reader.js';
import { Drawing, flowScene, place, shapeText, toPng, toSvg, treeScene } from './graph.js';
import { TONES, inputOf, settingOf, typeName, wordOf } from './words.js';
import { compare, listModels, remember, removeModel } from './compare.js';
import { mountTasks } from './tasks.js';

const EXAMPLES = [
  ['attention-6heads.onnx', '어텐션, 헤드 6개', 'ONNX'],
  ['attention-8heads.onnx', '어텐션, 헤드 8개', 'ONNX'],
  ['feedforward.onnx', '피드포워드 블록', 'ONNX'],
  ['feedforward-float32.tflite', '피드포워드, 32비트 실수', 'TFLite'],
  ['feedforward-int8.tflite', '피드포워드, 8비트 정수', 'TFLite'],
  ['feedforward.keras', '피드포워드', 'Keras'],
  ['feedforward-traced.pt', '피드포워드, 계산까지 저장', 'PyTorch'],
  ['feedforward.pt', '피드포워드, 가중치만 저장', 'PyTorch'],
  ['tiny-transformer.safetensors', '블록 4개 언어 모델', 'safetensors'],
  ['tiny-llama.gguf', '4비트로 줄인 언어 모델', 'GGUF'],
];

const number = (value) => Number(value).toLocaleString('ko-KR');
const size = (bytes) => {
  if (bytes < 1000) return `${number(bytes)}바이트`;
  const step = Math.min(4, Math.floor(Math.log10(bytes) / 3));
  const value = bytes / 1000 ** step;
  return `${value.toLocaleString('ko-KR', { maximumFractionDigits: value < 100 ? 1 : 0 })}${['', 'KB', 'MB', 'GB', 'TB'][step]}`;
};
/** 1,234,567,890 → 약 12.3억 */
const rough = (value) => (value >= 1e8 ? `약 ${(value / 1e8).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}억` : value >= 1e5 ? `약 ${(value / 1e4).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}만` : '');
const share = (part, whole) => (whole ? `${((part / whole) * 100).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}%` : '0%');
const digits = (value) => (Number.isNaN(value) ? '없음' : !Number.isFinite(value) ? (value > 0 ? '∞' : '−∞') : value === 0 ? '0' : Math.abs(value) >= 1e5 || Math.abs(value) < 1e-4 ? value.toExponential(2) : String(Number(value.toPrecision(4))).replace('-', '−'));

/** 태그를 만든다. 글은 늘 글로만 넣는다. */
export function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else if (key === 'class') element.className = value;
    else if (key === 'style') element.style.cssText = value;
    else element.setAttribute(key, value === true ? '' : value);
  }
  return put(element, ...children);
}

/** 안을 새로 채운다. 묶음은 풀고 빈 것은 건너뛴다. */
function put(element, ...children) {
  element.replaceChildren(...children.flat(3).filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}

class Stopped extends Error {}

/** 워커 하나. 물음마다 번호를 붙이고, 멈추면 기다리던 물음을 모두 돌려보낸다. */
class Helper {
  constructor(onProgress) {
    this.onProgress = onProgress;
    this.count = 0;
    this.waiting = new Map();
    this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => {
      if (data.type === 'progress' || data.type === 'code') { this.onProgress?.(data); return; }
      const wait = this.waiting.get(data.id);
      if (data.type === 'step') { wait?.onStep?.(data.done); return; }
      if (!wait) return;
      this.waiting.delete(data.id);
      if (data.type === 'done') wait.resolve(data.result);
      else wait.reject(new Error(data.message));
    };
    this.worker.onerror = (event) => { event.preventDefault(); this.end(new Error('이 브라우저에서는 파일을 읽는 부분이 돌지 않습니다. 브라우저를 새 판으로 올린 뒤 다시 열어 주세요.')); };
  }

  ask(type, data, { onStep, transfer } = {}) {
    this.count += 1;
    const id = this.count;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject, onStep });
      this.worker.postMessage({ type, id, ...data }, transfer ?? []);
    });
  }

  end(error = new Stopped('멈췄습니다.')) {
    this.worker.terminate();
    for (const { reject } of this.waiting.values()) reject(error);
    this.waiting.clear();
  }
}

function save(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const field = h('textarea', { style: 'position:fixed;opacity:0' });
    field.value = text;
    document.body.append(field);
    field.select();
    const done = document.execCommand('copy');
    field.remove();
    return done;
  }
}

export async function build(root) {
  let reader = null;
  let opening = null;
  let view = null;
  let graph = 0;
  let trees = new Map();
  let scene = null;
  let placing = null;
  let told = 0;

  // ------------------------------------------------------------ 뼈대
  const status = h('output', { class: 'net-status', 'aria-live': 'polite' });
  const bar = h('progress', { max: '1', value: '0', 'aria-label': '파일을 읽은 정도' });
  const cancel = h('button', { type: 'button', class: 'plain', onclick: () => opening?.end() }, '그만 읽기');
  const working = h('div', { class: 'net-working', hidden: true }, bar, cancel);
  const input = h('input', { type: 'file', id: 'net-file', multiple: true, accept: ACCEPT, onchange: () => { if (input.files.length) open([...input.files]); input.value = ''; } });
  const drop = h('label', { class: 'net-drop', for: 'net-file' }, h('strong', {}, '모델 파일 고르기'), h('span', {}, 'ONNX, safetensors, GGUF, TFLite, PyTorch(.pt, .pth), Keras(.keras, .h5) 파일을 엽니다. 끌어다 놓아도 됩니다. 여러 개로 나뉜 파일은 함께 고르세요.'), input);
  const examples = h('div', { class: 'net-examples', role: 'group', 'aria-label': '예제 모델' }, EXAMPLES.map(([name, label, kind]) => h('button', { type: 'button', class: 'plain', 'data-example': name, onclick: () => openExample(name) }, h('span', {}, label), h('small', {}, kind))));
  const summary = h('section', { id: 'net-summary', hidden: true, tabindex: '-1' });
  const structure = h('section', { id: 'net-structure', hidden: true });
  const layers = h('section', { id: 'net-layers', hidden: true });
  const against = h('section', { id: 'net-compare', hidden: true });
  const tasks = h('section', { id: 'net-tasks' });
  put(root,
    h('p', {}, '신경망 모델 파일을 열어 층과 연결을 그림으로 보고, 층을 눌러 모양과 값을 확인하세요. 파일은 이 기기 안에서만 읽고 밖으로 보내지 않습니다.'),
    h('section', { id: 'net-open' }, drop, h('h2', {}, '예제로 먼저 보기'), examples, status, working),
    summary, structure, layers, against, tasks,
    h('details', { id: 'net-help' }, h('summary', {}, '세는 방법과 파일 다루기'),
      h('ul', {},
        h('li', {}, '매개변수는 실수로 적힌 가중치와 양자화된 가중치의 개수입니다. 배치 정규화가 저장해 둔 평균과 분산도 함께 셉니다.'),
        h('li', {}, '모양이나 자리 번호를 적은 정수, 계산 그림에 하나만 적힌 수는 매개변수로 세지 않습니다.'),
        h('li', {}, '두 층이 같은 값을 함께 쓰면 한 번만 셉니다.'),
        h('li', {}, 'PyTorch 파일에는 프로그램이 들어 있을 수 있습니다. 여기서는 실행하지 않고 이름과 값만 읽습니다.'),
        h('li', {}, '파일은 이 브라우저 안에서만 읽습니다. 견주기에 쓰려고 이름, 크기, 층 목록만 이 브라우저에 남기며, ‘다른 모델과 견주기’에서 지울 수 있습니다.')),
      h('p', {}, '파일을 읽는 부분은 Netron 9.4.2(Lutz Roeder, MIT 라이선스)이고, 층의 자리는 dagre(MIT 라이선스)로 정합니다. 예제 모델은 이 사이트에서 만들었습니다. ', h('a', { href: new URL('./LICENSE.txt', import.meta.url).pathname }, '라이선스 전문'))),
  );

  // ------------------------------------------------------------ 열기
  function say(text, wrong = false) {
    status.textContent = text;
    status.classList.toggle('wrong', wrong);
  }

  async function open(files, { example = null, quiet = false } = {}) {
    opening?.end();
    const next = new Helper(({ type, size: code, done, total }) => {
      if (type === 'code') { if (code > 100000) say(`${files[0].name} 여는 중. 이 형식을 읽는 코드 ${size(code)}를 받습니다.`); return; }
      bar.value = total ? done / total : 0;
      say(`${files[0].name} 읽는 중, ${size(total)} 가운데 ${size(done)}`);
    });
    opening = next;
    say(`${files[0].name} 여는 중`);
    bar.removeAttribute('value');
    working.hidden = false;
    try {
      const result = await next.ask('open', { files });
      if (opening !== next) return false;
      reader?.end();
      reader = next;
      view = result;
      trees = new Map();
      graph = 0;
      say(`${view.file.name}을 열었습니다. 층 ${number(view.total.layers)}개, 매개변수 ${number(view.total.params)}개입니다.`);
      if (example ? location.hash !== `#network/${example}` && !/^#network\/task\//.test(location.hash) : location.hash !== '#network') history.replaceState(null, '', example ? `#network/${example}` : '#network');
      told += 1;
      render();
      if (!quiet) { summary.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); summary.focus({ preventScroll: true }); }
      const { id } = await remember(view);
      if (right !== id) { left = right; right = id; }
      renderCompare();
      return true;
    } catch (error) {
      next.end();
      if (opening === next) say(error instanceof Stopped ? '읽기를 멈췄습니다.' : error.message, !(error instanceof Stopped));
      return false;
    } finally {
      if (opening === next) { opening = null; working.hidden = true; }
    }
  }

  async function openExample(name, options = {}) {
    if (view?.file.name === name && !options.again) { if (!options.quiet) summary.scrollIntoView({ block: 'start' }); return true; }
    say(`${name} 받는 중`);
    try {
      const answer = await fetch(new URL(`./examples/${name}`, import.meta.url));
      if (!answer.ok) throw new Error(String(answer.status));
      return await open([new File([await answer.blob()], name)], { ...options, example: name });
    } catch {
      say('예제를 받지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.', true);
      return false;
    }
  }

  for (const type of ['dragenter', 'dragover']) root.addEventListener(type, (event) => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); drop.classList.add('over'); } });
  root.addEventListener('dragleave', (event) => { if (!root.contains(event.relatedTarget)) drop.classList.remove('over'); });
  root.addEventListener('drop', (event) => { drop.classList.remove('over'); if (event.dataTransfer?.files.length) { event.preventDefault(); open([...event.dataTransfer.files]); } });

  // ------------------------------------------------------------ 한눈에 보기
  function render() {
    renderSummary();
    renderStructure();
    renderLayers();
  }

  function weightText(layer) {
    return layer.tensors.map((index) => view.tensors[index]).filter(({ learned }) => learned).map(({ shape }) => shapeText(shape)).slice(0, 3).join(', ');
  }

  const titleOf = (layer) => layer.name || layer.type;

  function summaryText() {
    const { file, total, types } = view;
    const top = [...view.layers].filter(({ params }) => params).sort((a, b) => b.params - a.params).slice(0, 10);
    return [
      `${file.name} (${file.format}${file.producer ? `, ${file.producer}` : ''})`,
      `층 ${number(total.layers)}개, 가중치가 있는 층 ${number(total.weighted)}개`,
      `매개변수 ${number(total.params)}개, 가중치 용량 ${number(total.bytes)}바이트, 파일 크기 ${number(file.size)}바이트`,
      '', '자료형별 용량', ...types.map((type) => `${type.name}\t${number(type.count)}개\t${number(type.bytes)}바이트\t${share(type.bytes, total.bytes)}`),
      '', '가장 큰 층', ...top.map((layer, index) => `${index + 1}. ${titleOf(layer)}\t${layer.type}\t${weightText(layer)}\t${number(layer.params)}개`),
    ].join('\n');
  }

  function renderSummary() {
    const { file, total, types } = view;
    const tile = (name, value, note) => h('div', { class: 'tile' }, h('dt', {}, name), h('dd', {}, h('strong', {}, value), note ? h('span', {}, note) : null));
    const bits = total.params && total.bytes ? (view.tensors.filter(({ learned }) => learned).reduce((sum, { bytes }) => sum + bytes, 0) * 8) / total.params : 0;
    const top = [...view.layers].filter(({ params }) => params).sort((a, b) => b.params - a.params).slice(0, 10);
    const done = h('span', { class: 'net-said', role: 'status' });
    const flash = (text) => { done.textContent = text; setTimeout(() => { if (done.textContent === text) done.textContent = ''; }, 4000); };
    const notes = [...file.notes, ...(file.unknown ? [`읽지 못한 부분이 ${number(file.unknown)}곳 있어 그림에서 빠졌습니다.`] : []), ...(total.shared ? [`같은 값을 여러 층이 함께 쓰는 가중치가 ${number(total.shared)}개 있습니다. 한 번만 셌습니다.`] : [])];
    summary.hidden = false;
    put(summary,
      h('h2', {}, file.name), h('p', { class: 'soft' }, [file.format, file.producer, ...file.imports.slice(0, 3)].filter(Boolean).join(', ')),
      notes.map((note) => h('p', { class: 'net-note' }, note)),
      h('dl', { class: 'tiles' },
        tile('매개변수', number(total.params), rough(total.params) || (total.constants ? `그 밖의 상수 ${number(total.constants)}개` : '')),
        tile('층', number(total.layers), `가중치가 있는 층 ${number(total.weighted)}개`),
        tile('가중치 용량', size(total.bytes), bits ? `값 하나에 평균 ${bits.toLocaleString('ko-KR', { maximumFractionDigits: 2 })}비트` : ''),
        tile('파일 크기', size(file.size), file.files > 1 ? `파일 ${file.files}개` : '')),
      types.length ? [h('h3', {}, '자료형별 용량'), h('ul', { class: 'bars', id: 'net-types' }, types.map((type) => h('li', {},
        h('div', {}, h('b', {}, type.name), typeName(type.name) ? h('span', { class: 'soft' }, ` ${typeName(type.name)}`) : null, h('span', { class: 'value' }, `${size(type.bytes)}, ${share(type.bytes, total.bytes)}`)),
        h('i', { style: `width:${Math.max(0.5, (type.bytes / types[0].bytes) * 100)}%`, title: `${type.name}: 값 ${number(type.count)}개, ${number(type.bytes)}바이트` }))))] : null,
      top.length ? [h('h3', {}, top.length === 10 ? '가장 큰 층 열 개' : `큰 층부터 ${number(top.length)}개`), h('ol', { class: 'bars pick', id: 'net-top' }, top.map((layer) => h('li', {}, h('button', { type: 'button', onclick: () => jump(layer.id) },
        h('span', { class: 'line' }, h('b', {}, titleOf(layer)), h('span', { class: 'soft' }, ` ${layer.name && layer.type !== 'Module' && layer.type !== 'Weights' ? `${layer.type}, ` : ''}${weightText(layer)}`), h('span', { class: 'value' }, `${number(layer.params)}개, ${share(layer.params, total.params)}`)),
        h('i', { style: `width:${Math.max(0.5, (layer.params / top[0].params) * 100)}%` })))))] : null,
      file.about.length ? h('details', {}, h('summary', {}, `파일에 적힌 정보 ${number(file.about.length)}개`), h('dl', { class: 'pairs' }, file.about.map(({ name, value }) => [h('dt', {}, settingOf(name) || name, settingOf(name) ? h('small', {}, name) : null), h('dd', {}, value)]))) : null,
      h('div', { class: 'row' },
        h('button', { type: 'button', id: 'net-copy', onclick: async () => flash((await copy(summaryText())) ? '요약을 복사했습니다.' : '복사하지 못했습니다. 브라우저의 복사 허용을 확인해 주세요.') }, '요약 복사'),
        h('button', { type: 'button', id: 'net-csv', onclick: () => { save(new Blob(['\ufeff', layerCsv()], { type: 'text/csv' }), `${file.name}-층.csv`); flash('층 목록을 저장했습니다.'); } }, '층 목록 CSV 저장'),
        h('button', { type: 'button', id: 'net-send', onclick: () => send(flash) }, '편집 화면으로 보내기'), done),
    );
  }

  function layerCsv() {
    const cell = (value) => `"${String(value).replaceAll('"', '""')}"`;
    const rows = view.layers.map((layer) => {
      const out = layer.outputs[0]?.values[0];
      return [layer.id + 1, layer.name, layer.type, wordOf(layer, view).name, layer.tensors.map((index) => `${view.tensors[index].name} ${shapeText(view.tensors[index].shape)} ${view.tensors[index].type}`).join('; '), layer.params, layer.bytes, shapeText(out?.shape)];
    });
    return [['번호', '이름', '종류', '우리말 이름', '가중치', '매개변수', '바이트', '내보내는 모양'], ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
  }

  // ------------------------------------------------------------ 편집 화면(EA 모델)으로 보내기
  /** 층은 요소로, 층 사이의 연결은 연결로 옮긴다. 편집 화면이 여는 QEA와 같은 표를 쓴다. */
  async function qea() {
    const SQL = await window.initSqlJs();
    const db = new SQL.Database();
    db.run('CREATE TABLE t_object(Object_ID INTEGER PRIMARY KEY,Name TEXT,Object_Type TEXT);CREATE TABLE t_connector(Start_Object_ID INTEGER,End_Object_ID INTEGER,Connector_Type TEXT);BEGIN');
    const ids = new Map();
    const add = (key, name, type) => { ids.set(key, ids.size + 1); db.run('INSERT INTO t_object VALUES(?,?,?)', [ids.size, name, type]); };
    const link = (from, to, kind) => { if (ids.has(from) && ids.has(to)) db.run('INSERT INTO t_connector VALUES(?,?,?)', [ids.get(from), ids.get(to), kind]); };
    const shown = view.graphs[graph];
    if (shown.flow) {
      for (const [index, port] of shown.inputs.entries()) add(`i${index}`, port.name || '입력', 'Input');
      for (const id of shown.nodes) add(id, titleOf(view.layers[id]), view.layers[id].type);
      for (const [index, port] of shown.outputs.entries()) add(`o${index}`, port.name || '출력', 'Output');
      const key = (end) => end.node ?? `${end.port === 'in' ? 'i' : 'o'}${end.index}`;
      for (const edge of shown.edges) link(key(edge.from), key(edge.to), edge.shape?.length ? shapeText(edge.shape) : '연결');
    } else {
      const tree = treeOf(graph);
      for (const node of tree.nodes) add(node.id, `${node.name}${node.repeat > 1 ? ` ×${node.repeat}` : ''}`, node.layer === null ? 'Package' : view.layers[node.layer].type);
      for (const { from, to } of tree.edges) link(from, to, '포함');
    }
    db.run('COMMIT');
    const bytes = db.export();
    db.close();
    return new File([bytes], `${view.file.name.replace(/\.[^.]+$/, '')}.qea`);
  }

  async function send(flash) {
    if (typeof window.openModel !== 'function' || typeof window.initSqlJs !== 'function') { flash('편집 화면이 아직 준비되지 않았습니다. 잠시 뒤 다시 눌러 주세요.'); return; }
    await window.openModel(await qea());
    location.hash = '#ea';
    document.getElementById('editor')?.scrollIntoView({ block: 'start' });
    document.getElementById('query')?.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ 구조 그림
  const canvas = h('canvas', { id: 'net-canvas', tabindex: '0', role: 'application', 'aria-label': '모델 구조 그림. 화살표 키로 층을 옮겨 다니고 더하기, 빼기 키로 크기를 바꿉니다.' });
  const scaleText = h('span', { class: 'soft', id: 'net-scale' });
  const drawing = new Drawing(canvas, { onSelect: (node) => { showDetail(node); heard.textContent = node?.label ?? ''; }, onChange: (scale) => { scaleText.textContent = `${Math.round(scale * 100)}%`; } });
  const detail = h('div', { id: 'net-detail', role: 'region', 'aria-label': '고른 층' });
  const heard = h('p', { class: 'heard', role: 'status' });
  const waitText = h('p', { class: 'net-wait', role: 'status', hidden: true });
  const graphPick = h('select', { 'aria-label': '볼 그림', onchange: () => { graph = Number(graphPick.value); draw(); } });
  const find = h('input', { type: 'search', 'aria-label': '그림에서 층 찾기', placeholder: '층 이름이나 종류', onkeydown: (event) => { if (event.key === 'Enter') { event.preventDefault(); seek(event.shiftKey ? -1 : 1); } }, oninput: () => { found = -1; foundText.textContent = ''; } });
  const foundText = h('span', { class: 'soft', role: 'status' });
  const wide = h('button', { type: 'button', class: 'plain', 'aria-pressed': 'false', onclick: () => widen(!structure.classList.contains('wide')) }, '넓게 보기');
  const structureNote = h('p', { class: 'soft' });
  const legend = h('ul', { class: 'legend', 'aria-label': '색이 뜻하는 것' });
  let found = -1;

  const treeOf = (id) => { if (!trees.has(id)) trees.set(id, nameTree(view, id)); return trees.get(id); };

  function widen(on) {
    if (on === structure.classList.contains('wide')) return;
    structure.classList.toggle('wide', on);
    document.documentElement.classList.toggle('net-locked', on);
    drawing.wide = on;
    wide.textContent = on ? '돌아가기' : '넓게 보기';
    wide.setAttribute('aria-pressed', String(on));
    if (!on) structure.scrollIntoView({ block: 'start' });
  }
  structure.addEventListener('keydown', (event) => { if (event.key === 'Escape' && structure.classList.contains('wide') && !event.defaultPrevented) { widen(false); wide.focus(); } });
  addEventListener('hashchange', () => { if (!location.hash.startsWith('#network')) widen(false); });

  function seek(step) {
    const word = find.value.trim().toLowerCase();
    if (!word || !scene) return;
    const hits = scene.nodes.filter((node) => `${node.label} ${node.lines.join(' ')} ${node.layer !== undefined ? view.layers[node.layer].name : ''}`.toLowerCase().includes(word));
    if (!hits.length) { foundText.textContent = '찾는 층이 없습니다.'; return; }
    found = (found + step + hits.length) % hits.length;
    foundText.textContent = `${number(hits.length)}개 가운데 ${number(found + 1)}번째`;
    drawing.select(hits[found].key, { reveal: true });
  }

  function renderStructure() {
    structure.hidden = false;
    const tool = (text, label, action) => h('button', { type: 'button', class: 'plain', 'aria-label': label, title: label, onclick: action }, text);
    if (!structure.childElementCount) put(structure,
      h('h2', {}, '구조'), structureNote,
      h('div', { class: 'row tools' }, graphPick, h('span', { class: 'find' }, find, tool('찾기', '다음 층 찾기', () => seek(1))), foundText,
        h('span', { class: 'spacer' }), tool('−', '작게', () => drawing.zoom(0.8)), scaleText, tool('+', '크게', () => drawing.zoom(1.25)), tool('전체', '그림 전체를 한 화면에', () => scene && drawing.fit()), wide),
      h('div', { class: 'stage' }, h('div', { class: 'paper' }, canvas, waitText, heard), detail),
      legend,
      h('div', { class: 'row' },
        h('button', { type: 'button', id: 'net-png', onclick: async () => { if (!scene) return; const { blob, scale } = await toPng(scene); if (!blob) { foundText.textContent = '그림이 너무 커서 PNG로 만들지 못했습니다. SVG로 저장해 주세요.'; return; } save(blob, `${view.file.name}-구조.png`); foundText.textContent = scale < 0.7 ? '그림이 커서 줄여 저장했습니다. 글자가 작으면 SVG로 저장하세요.' : ''; } }, '그림 PNG 저장'),
        h('button', { type: 'button', id: 'net-svg', onclick: () => scene && save(new Blob([toSvg(scene, view.file.name)], { type: 'image/svg+xml' }), `${view.file.name}-구조.svg`) }, '그림 SVG 저장'),
        h('span', { class: 'soft' }, '그림은 끌어서 옮기고, 두 손가락으로 벌리거나 Ctrl을 누른 채 휠을 굴려 키웁니다.')),
    );
    put(graphPick, ...view.graphs.filter(({ nodes }) => nodes.length).map(({ id, name, nodes }) => new Option(`${name || (id ? `안쪽 그림 ${id}` : '전체')} (층 ${number(nodes.length)}개)`, id)));
    graphPick.hidden = graphPick.length < 2;
    draw();
  }

  async function draw(focus = null) {
    const id = graph;
    const mark = told;
    graphPick.value = String(id);
    found = -1;
    foundText.textContent = '';
    const shown = view.graphs[id];
    scene = null;
    structureNote.textContent = view.file.kind === 'gguf' && shown.flow ? `GGUF에는 층의 연결이 적혀 있지 않습니다. 파일에 적힌 구조 이름(${shown.name || '알 수 없음'})에 맞춰 보통의 순서로 이었습니다.`
      : shown.flow || shown.nodes.length < 2 ? '층을 누르면 드나드는 값의 모양과 가중치가 나옵니다.'
        : '이 파일에는 층의 이름과 값만 있고 연결은 적혀 있지 않습니다. 이름의 앞부분이 같은 층끼리 묶었고, 번호만 다르고 속이 같은 묶음은 하나로 접었습니다.';
    const next = shown.flow || shown.nodes.length < 2 ? flowScene(view, id) : treeScene(view, treeOf(id));
    placing?.end();
    const helper = next.tree ? null : new Helper();
    placing = helper;
    waitText.hidden = false;
    waitText.textContent = '층의 자리를 정하는 중입니다.';
    let late = null;
    // 20초가 넘게 걸리면 빠른 배치로 바꾼다.
    const ask = (nodes, edges, options) => Promise.race([
      helper.ask('layout', { nodes, edges, options }).catch(() => null),
      new Promise((resolve) => { late = setTimeout(resolve, 20000, null); }),
    ]);
    await place(next, ask);
    clearTimeout(late);
    helper?.end();
    if (placing === helper) placing = null;
    if (mark !== told || id !== graph) return;
    waitText.hidden = true;
    scene = next;
    drawing.show(scene);
    const tones = [...new Set(scene.nodes.filter(({ kind }) => kind === 'layer').map(({ tone }) => (tone === 'other' ? 'math' : tone)))];
    put(legend, ...Object.keys(TONES).filter((tone) => tones.includes(tone)).map((tone) => h('li', {}, h('i', { style: `background:${TONES[tone].color}` }), tone === 'math' && scene.nodes.some((node) => node.tone === 'other') ? '계산, 그 밖의 층' : TONES[tone].name)));
    legend.hidden = tones.length < 2;
    showDetail(null);
    if (focus !== null) choose(focus);
  }

  function choose(id) {
    const node = scene?.nodes.find((entry) => entry.layer === id) ?? (scene?.tree ? scene.nodes.find((entry) => entry.tree !== undefined && treeOf(graph).nodes[entry.tree].twins.includes(id)) : null);
    if (node) drawing.select(node.key, { reveal: true, quiet: true });
    showDetail(node ?? null, id);
  }

  /** 목록에서 고른 층을 그림에서 보인다. 다른 그림에 있으면 그 그림으로 바꾼다. */
  async function jump(id) {
    const owner = view.graphs.find(({ nodes }) => nodes.includes(id)) ?? view.graphs[0];
    if (owner.id !== graph || !scene) { graph = owner.id; await draw(id); } else choose(id);
    structure.scrollIntoView({ block: 'start' });
    canvas.focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ 층 하나
  function showDetail(node, id = node?.layer) {
    const close = () => { drawing.select(null); canvas.focus({ preventScroll: true }); };
    if (!node && id === undefined) { put(detail, h('p', { class: 'soft' }, '그림에서 층을 누르면 여기에 모양과 값이 나옵니다.')); return; }
    if (node?.kind === 'port') {
      const { side, index } = node.port;
      const port = view.graphs[graph][side][index];
      const key = side === 'inputs' ? 'in' : 'out';
      const linked = view.graphs[graph].edges.filter((edge) => (side === 'inputs' ? edge.from : edge.to).port === key && (side === 'inputs' ? edge.from : edge.to).index === index).map((edge) => (side === 'inputs' ? edge.to : edge.from).node).filter((value) => value !== undefined);
      put(detail, heading(side === 'inputs' ? '모델에 넣는 값' : '모델이 내놓는 값', port.name, close), h('dl', { class: 'pairs' }, h('dt', {}, '모양'), h('dd', {}, port.values[0]?.shape?.length ? shapeText(port.values[0].shape) : '적혀 있지 않음'), h('dt', {}, '자료형'), h('dd', {}, port.values[0]?.type || '적혀 있지 않음')), h('h4', {}, side === 'inputs' ? '받는 층' : '내보내는 층'), h('div', { class: 'row' }, [...new Set(linked)].map(layerButton)));
      return;
    }
    if (id === undefined) {
      const entry = treeOf(graph).nodes[node.tree];
      const children = scene.edges.filter(({ from }) => from === node.key).map(({ to }) => scene.nodes.find(({ key }) => key === to));
      put(detail, heading('이름 묶음', entry.path || view.file.name, close),
        h('p', {}, `매개변수 ${number(entry.params)}개, 전체의 ${share(entry.params, view.total.params)}`),
        entry.repeat > 1 ? h('p', {}, `속이 똑같은 묶음 ${number(entry.repeat)}개를 하나로 접었습니다. 하나에 매개변수가 ${number(entry.params / entry.repeat)}개씩 있습니다.`) : null,
        h('h4', {}, '안에 든 것'), h('div', { class: 'row' }, children.map((child) => h('button', { type: 'button', class: 'plain', onclick: () => drawing.select(child.key, { reveal: true }) }, child.lines[0]))));
      return;
    }
    showLayer(id, node, close);
  }

  const heading = (kind, name, close) => h('div', { class: 'head' }, h('h3', {}, kind), h('button', { type: 'button', class: 'plain', 'aria-label': '층 설명 닫기', onclick: close }, '닫기'), name ? h('p', { class: 'path' }, name) : null);
  const layerButton = (id) => h('button', { type: 'button', class: 'plain', onclick: () => choose(id) }, titleOf(view.layers[id]));

  function showLayer(id, node, close) {
    const layer = view.layers[id];
    const word = wordOf(layer, view);
    const shown = view.graphs.find(({ nodes }) => nodes.includes(id)) ?? view.graphs[graph];
    const entry = node?.tree !== undefined ? treeOf(graph).nodes[node.tree] : null;
    const generic = layer.type === 'Module' || layer.type === 'Weights';
    const weights = [...layer.inputs, ...layer.outputs].flatMap((argument) => argument.values.filter(({ tensor }) => tensor !== undefined).map(({ tensor }) => ({ name: argument.name, tensor })));
    for (const attribute of layer.attributes) if (attribute.tensor !== undefined) weights.push({ name: attribute.name, tensor: attribute.tensor });
    const arriving = shown.edges.filter(({ to }) => to.node === id);
    const leaving = shown.edges.filter(({ from }) => from.node === id);
    const flowing = (edges, end) => h('ul', { class: 'flow' }, edges.map((edge) => {
      const other = edge[end];
      const port = other.node === undefined ? (end === 'from' ? shown.inputs : shown.outputs)[other.index] : null;
      return h('li', {}, other.node !== undefined ? layerButton(other.node) : h('b', {}, `${end === 'from' ? '모델 입력' : '모델 출력'} ${port?.name ?? ''}`), h('span', {}, edge.shape?.length ? `${shapeText(edge.shape)}${edge.type ? ` ${edge.type}` : ''}` : '모양이 적혀 있지 않음'));
    }));
    const main = layer.attributes.filter(({ usual, tensor }) => !usual && tensor === undefined);
    const usual = layer.attributes.filter(({ usual: common, tensor }) => common && tensor === undefined);
    const settings = (list) => h('dl', { class: 'pairs' }, list.map(({ name, value }) => [h('dt', {}, settingOf(name) || name, settingOf(name) ? h('small', {}, name) : null), h('dd', {}, value === '' ? '비어 있음' : value)]));
    put(detail, [
      heading(generic ? (word.name ? `${word.name}(짐작)` : '층') : word.name && word.name.toLowerCase() !== layer.type.toLowerCase() ? `${word.name} ${layer.type}` : layer.type, layer.name, close),
      entry && entry.twins.length > 1 ? h('label', { class: 'twin' }, '볼 층 ', h('select', { onchange: (event) => showLayer(Number(event.target.value), node, close) }, entry.twins.map((twin) => { const option = new Option(view.layers[twin].name, twin); option.selected = twin === id; return option; }))) : null,
      word.text ? h('p', {}, word.text) : null,
      layer.chain.length ? h('p', {}, `바로 뒤에 ${layer.chain.map((name) => name.split('.').pop()).join(', ')} 계산이 붙어 있습니다.`) : null,
      layer.params ? h('p', {}, h('b', {}, `매개변수 ${number(layer.params)}개`), `, ${size(layer.bytes)}, 전체의 ${share(layer.params, view.total.params)}`) : null,
      weights.length ? [h('h4', {}, '가지고 있는 값'), h('div', { class: 'held' }, weights.map(({ name, tensor }) => held(name, tensor)))] : null,
      arriving.length ? [h('h4', {}, '들어오는 값'), flowing(arriving, 'from')] : null,
      leaving.length ? [h('h4', {}, '나가는 값'), flowing(leaving, 'to')] : null,
      layer.graphs.length ? [h('h4', {}, '안쪽 그림'), h('div', { class: 'row' }, layer.graphs.map(({ name, id: inner }) => h('button', { type: 'button', class: 'plain', onclick: () => { graph = inner; draw(); } }, `${name} 열기 (층 ${number(view.graphs[inner].nodes.length)}개)`)))] : null,
      main.length ? [h('h4', {}, '설정'), settings(main)] : null,
      usual.length ? h('details', {}, h('summary', {}, `흔히 쓰는 값 그대로인 설정 ${number(usual.length)}개`), settings(usual)) : null,
    ]);
    detail.scrollTop = 0;
  }

  // ------------------------------------------------------------ 값 보기
  function held(name, index) {
    const tensor = view.tensors[index];
    const place = h('div', { class: 'values', hidden: true });
    const button = h('button', { type: 'button', class: 'plain', 'aria-expanded': 'false', onclick: () => {
      if (!place.hidden) { place.hidden = true; button.textContent = '값 보기'; button.setAttribute('aria-expanded', 'false'); return; }
      place.hidden = false;
      button.textContent = '값 접기';
      button.setAttribute('aria-expanded', 'true');
      if (!place.childElementCount) showValues(place, tensor, index);
    } }, '값 보기');
    const label = inputOf(name.split('.').pop());
    return h('div', { class: 'tensor' }, h('div', { class: 'line' }, h('b', {}, label ? `${label} ` : '', h('code', {}, name)), button),
      h('p', { class: 'soft' }, `${shapeText(tensor.shape)}, ${tensor.type}${typeName(tensor.type) ? `(${typeName(tensor.type)})` : ''}, ${tensor.shape.length ? `값 ${number(tensor.count)}개, ` : ''}${size(tensor.bytes)}`),
      tensor.quantized ? h('p', { class: 'soft' }, tensor.quantized) : null,
      tensor.names?.length ? h('p', { class: 'soft' }, `${[tensor.name, ...tensor.names].join(', ')} 층이 같은 값을 함께 씁니다.`) : null,
      place);
  }

  async function showValues(place, tensor, index) {
    const wait = h('p', { class: 'soft', role: 'status' }, '값을 세는 중입니다.');
    put(place, wait);
    const from = reader;
    let result;
    try {
      result = await from.ask('inspect', { index }, { onStep: (done) => { wait.textContent = `값을 세는 중입니다. ${Math.round(done * 100)}%`; } });
    } catch (error) {
      if (!(error instanceof Stopped)) put(place, h('p', { class: 'net-note' }, error.message));
      return;
    }
    if (!result) { put(place, h('p', { class: 'soft' }, '다른 값을 세느라 멈췄습니다. ', h('button', { type: 'button', class: 'plain', onclick: () => showValues(place, tensor, index) }, '다시 세기'))); return; }
    const { min, max, mean, deviation, zeros, odd, bins, plane, seen, count } = result;
    const most = Math.max(...bins, 1);
    const step = (max - min) / bins.length;
    const said = h('span', { class: 'soft', role: 'status' });
    const range = (at) => (max > min ? `${digits(min + step * at)} ~ ${digits(min + step * (at + 1))}` : digits(min));
    put(place, [
      h('dl', { class: 'stats' }, [['가장 작은 값', digits(min)], ['가장 큰 값', digits(max)], ['평균', digits(mean)], ['표준 편차', digits(deviation)], ['0인 값', count ? share(zeros, count) : '없음']].map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value)))),
      odd ? h('p', { class: 'net-note' }, `수가 아니거나 끝없이 큰 값(NaN, 무한대)이 ${number(odd)}개 있습니다. 셈에서 뺐습니다.`) : null,
      seen > 1 && max > min ? h('figure', { class: 'histogram' }, h('figcaption', {}, '값의 분포'),
        h('div', { class: 'plot', role: 'img', 'aria-label': `값의 분포. 가장 많은 구간은 ${range(bins.indexOf(most))}이고 ${number(most)}개입니다.` }, bins.map((value, at) => h('span', { title: `${range(at)}: ${number(value)}개` }, h('i', { style: `height:${value ? Math.max(1.5, (value / most) * 100) : 0}%` })))),
        h('div', { class: 'ends' }, h('span', {}, digits(min)), h('span', {}, digits(max)))) : null,
      plane.rows > 1 && plane.cols > 1 && max > min ? heat(plane, min, max, tensor.shape) : null,
      plane.table.length ? h('div', { class: 'cells' }, h('table', {}, h('caption', {}, tensor.shape.length > 2 ? `앞쪽 축이 모두 첫 번째인 ${number(plane.rows)}×${number(plane.cols)} 표의 왼쪽 위` : count > 64 ? '왼쪽 위 일부' : '모든 값'), h('tbody', {}, plane.table.map((row) => h('tr', {}, row.map((value) => h('td', {}, digits(value)))))))) : null,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'plain', onclick: async () => { said.textContent = (await copy(plane.table.map((row) => row.join('\t')).join('\n'))) ? '보이는 값을 복사했습니다.' : '복사하지 못했습니다.'; } }, '보이는 값 복사'),
        count <= 2 ** 28 ? h('button', { type: 'button', class: 'plain', onclick: async () => {
          said.textContent = '파일을 만드는 중입니다.';
          try { save(await from.ask('npy', { index }), `${(tensor.name || 'tensor').replace(/[\\/:*?"<>|]/g, '_')}.npy`); said.textContent = 'NumPy 파일로 저장했습니다.'; } catch (error) { said.textContent = error.message; }
        } }, 'NPY로 저장') : null, said),
    ].filter(Boolean));
  }

  /** 표의 값을 색으로: 음수는 파랑, 0은 회색, 양수는 빨강 */
  function heat(plane, min, max, shape) {
    const { rows, cols, values } = plane.grid;
    const reach = Math.max(Math.abs(min), Math.abs(max)) || 1;
    const picture = h('canvas', { width: cols, height: rows, role: 'img', 'aria-label': `가중치 값을 색으로 나타낸 ${rows}×${cols} 그림` });
    const ctx = picture.getContext('2d');
    const image = ctx.createImageData(cols, rows);
    const middle = [240, 239, 236];
    for (const [index, value] of values.entries()) {
      const part = Number.isFinite(value) ? Math.max(-1, Math.min(1, value / reach)) : 0;
      const end = part < 0 ? [42, 120, 214] : [227, 73, 72];
      const strength = Math.sqrt(Math.abs(part));
      image.data.set([...middle.map((base, channel) => Math.round(base + (end[channel] - base) * strength)), 255], index * 4);
    }
    ctx.putImageData(image, 0, 0);
    const tip = h('span', { class: 'soft', role: 'status' }, rows < plane.rows || cols < plane.cols ? `${number(plane.rows)}행 ${number(plane.cols)}열에서 고르게 뽑은 ${rows}행 ${cols}열입니다.` : `${rows}행 ${cols}열 전부입니다.`);
    const usual = tip.textContent;
    picture.addEventListener('pointermove', (event) => {
      const bounds = picture.getBoundingClientRect();
      const col = Math.min(cols - 1, Math.max(0, Math.floor(((event.clientX - bounds.left) / bounds.width) * cols)));
      const row = Math.min(rows - 1, Math.max(0, Math.floor(((event.clientY - bounds.top) / bounds.height) * rows)));
      tip.textContent = `${number(Math.floor((row * plane.rows) / rows) + 1)}행 ${number(Math.floor((col * plane.cols) / cols) + 1)}열: ${digits(values[row * cols + col])}`;
    });
    picture.addEventListener('pointerleave', () => { tip.textContent = usual; });
    picture.style.aspectRatio = `${Math.min(4, Math.max(0.5, cols / rows))}`;
    return h('figure', { class: 'heat' }, h('figcaption', {}, shape.length > 2 ? '마지막 두 축의 값을 색으로' : '값을 색으로'), picture, h('div', { class: 'ramp' }, h('span', {}, `−${digits(reach)}`), h('i', {}), h('span', {}, `+${digits(reach)}`)), tip);
  }

  // ------------------------------------------------------------ 층 목록
  function renderLayers() {
    layers.hidden = false;
    let word = '';
    let order = 'file';
    let shown = 60;
    const body = h('ul', { class: 'layer-list' });
    const count = h('p', { class: 'soft', role: 'status' });
    const more = h('button', { type: 'button', class: 'plain', onclick: () => { shown += 200; fill(); } }, '더 보기');
    const fill = () => {
      const list = view.layers.filter((layer) => !word || `${layer.name} ${layer.type} ${wordOf(layer, view).name}`.toLowerCase().includes(word));
      if (order === 'params') list.sort((a, b) => b.params - a.params);
      if (order === 'name') list.sort((a, b) => titleOf(a).localeCompare(titleOf(b), 'ko', { numeric: true }));
      count.textContent = word ? `${number(list.length)}개를 찾았습니다.` : `층 ${number(list.length)}개`;
      put(body, ...list.slice(0, shown).map((layer) => {
        const kind = wordOf(layer, view).name;
        const generic = layer.type === 'Module' || layer.type === 'Weights';
        return h('li', {}, h('button', { type: 'button', onclick: () => jump(layer.id) }, h('b', {}, titleOf(layer)), h('span', {}, [generic ? '' : layer.type, kind && kind.toLowerCase() !== layer.type.toLowerCase() ? kind : ''].filter(Boolean).join(', ')), h('span', {}, weightText(layer)), h('span', { class: 'value' }, layer.params ? `${number(layer.params)}개` : '')));
      }));
      more.hidden = list.length <= shown;
      more.textContent = `더 보기 (남은 층 ${number(Math.max(0, list.length - shown))}개)`;
    };
    put(layers, h('h2', {}, '층 목록'),
      h('div', { class: 'row' }, h('input', { type: 'search', 'aria-label': '층 목록에서 찾기', placeholder: '이름이나 종류로 찾기', oninput: (event) => { word = event.target.value.trim().toLowerCase(); shown = 60; fill(); } }),
        h('select', { 'aria-label': '늘어놓는 순서', onchange: (event) => { order = event.target.value; fill(); } }, new Option('파일에 적힌 순서', 'file'), new Option('매개변수가 많은 순서', 'params'), new Option('이름 순서', 'name'))),
      count, body, more);
    fill();
  }

  // ------------------------------------------------------------ 견주기
  let left = null;
  let right = null;
  async function renderCompare() {
    const models = await listModels();
    against.hidden = models.length < 1;
    if (!models.length) return;
    // 처음에는 왼쪽에 먼저 연 모델, 오른쪽에 방금 연 모델을 둔다. 고른 뒤에는 고른 대로 둔다.
    if (!models.some(({ id }) => id === right)) right = models.find(({ id }) => id !== left)?.id ?? null;
    if (!models.some(({ id }) => id === left) || left === right) left = models.find(({ id }) => id !== right)?.id ?? null;
    const pick = (chosen, label, change) => h('label', {}, `${label} `, h('select', { onchange: (event) => { change(event.target.value); renderCompare(); } }, models.map(({ id, name }) => { const option = new Option(name, id); option.selected = id === chosen; return option; })));
    const [a, b] = [models.find(({ id }) => id === left), models.find(({ id }) => id === right)];
    put(against, h('h2', {}, '다른 모델과 견주기'),
      a && b ? [h('div', { class: 'row' }, pick(left, '왼쪽', (value) => { if (value === right) right = left; left = value; }), pick(right, '오른쪽', (value) => { if (value === left) left = right; right = value; })), table(a, b)] : h('p', {}, '모델을 하나 더 열면 층 수, 매개변수 수, 용량과 가중치 모양을 나란히 견줍니다.'),
      h('details', {}, h('summary', {}, `이 브라우저에 남은 모델 요약 ${number(models.length)}개`), h('ul', { class: 'kept' }, models.map(({ id, name, params, when }) => h('li', {}, h('span', {}, h('b', {}, name), h('span', { class: 'soft' }, ` 매개변수 ${number(params)}개, ${new Date(when).toLocaleDateString('ko-KR')}`)), h('button', { type: 'button', class: 'plain', 'aria-label': `${name} 요약 지우기`, onclick: async () => { await removeModel(id); renderCompare(); } }, '지우기'))))));
  }

  function table(a, b) {
    const row = (name, first, second, text = number) => h('tr', {}, h('th', { scope: 'row' }, name), h('td', {}, text(first)), h('td', {}, text(second)), h('td', {}, first === second ? '같음' : first && second ? `${(second / first).toLocaleString('ko-KR', { maximumFractionDigits: 3 })}배` : ''));
    const { same, changed, onlyA, onlyB, flows } = compare(a, b);
    const some = (title, list, text) => (list.length ? h('details', { open: list.length <= 8 }, h('summary', {}, `${title} ${number(list.length)}개`), h('ul', {}, list.slice(0, 60).map((item) => h('li', {}, text(item))), list.length > 60 ? h('li', {}, `그 밖에 ${number(list.length - 60)}개`) : null)) : null);
    return h('div', { id: 'net-table' }, h('div', { class: 'cells' }, h('table', { class: 'versus' }, h('thead', {}, h('tr', {}, h('td', {}), h('th', { scope: 'col' }, a.name), h('th', { scope: 'col' }, b.name), h('th', { scope: 'col' }, '오른쪽 ÷ 왼쪽'))), h('tbody', {},
      row('층', a.layers, b.layers), row('가중치가 있는 층', a.weighted, b.weighted), row('매개변수', a.params, b.params), row('가중치 용량', a.bytes, b.bytes, size), row('파일 크기', a.size, b.size, size)))),
    h('p', {}, `이름과 모양이 같은 가중치가 ${number(same)}개 있습니다.${!changed.length && !onlyA.length && !onlyB.length ? ' 다른 가중치는 없습니다.' : ''}`),
    some('모양이나 자료형이 다른 가중치', changed, ({ name, from, to }) => `${name}: ${from} → ${to}`),
    some('내보내는 모양이 다른 층', flows, ({ name, from, to }) => `${name}: ${from} → ${to}`),
    some(`${a.name}에만 있는 가중치`, onlyA, ({ name, text }) => `${name} ${text}`),
    some(`${b.name}에만 있는 가중치`, onlyB, ({ name, text }) => `${name} ${text}`));
  }

  const learning = mountTasks(tasks, { h, openExample, find: (name) => { const layer = view?.layers.find((item) => item.name === name); if (layer) jump(layer.id); }, compareWith: async (first, second) => { await openExample(first, { quiet: true }); await openExample(second, { quiet: true }); against.scrollIntoView({ block: 'start' }); }, send: () => document.getElementById('net-send')?.click() });
  await renderCompare();

  return {
    go(path) {
      const [kind, name] = path.split('/');
      if (kind === 'task') { learning.go(name); return; }
      if (EXAMPLES.some(([file]) => file === path)) openExample(path);
    },
  };
}
