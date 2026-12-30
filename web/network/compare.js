// 열어 본 모델의 요약을 이 브라우저에 남기고 두 모델을 견준다. 파일과 값은 남기지 않는다.
const NAME = 'model-atlas-network';
const KEEP = 12;
const LIMIT = 4000;
let store = null;
let memory = [];

function database() {
  store ??= new Promise((resolve) => {
    let request;
    try { request = indexedDB.open(NAME, 1); } catch { resolve(null); return; }
    request.onupgradeneeded = () => request.result.createObjectStore('models', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return store;
}

async function run(mode, action) {
  const db = await database();
  if (!db) return undefined;
  return new Promise((resolve) => {
    try {
      const change = db.transaction('models', mode);
      const request = action(change.objectStore('models'));
      change.oncomplete = () => resolve(request?.result);
      change.onerror = () => resolve(undefined);
      change.onabort = () => resolve(undefined);
    } catch { resolve(undefined); }
  });
}

/** 최근에 연 것부터 */
export async function listModels() {
  const saved = await run('readonly', (table) => table.getAll());
  if (Array.isArray(saved)) memory = saved;
  return [...memory].sort((first, second) => second.when - first.when);
}

export async function removeModel(id) {
  memory = memory.filter((model) => model.id !== id);
  await run('readwrite', (table) => table.delete(id));
}

/** 견주기에 필요한 것만 추린다. */
export function digest(view, when = Date.now()) {
  const text = (shape) => (shape.length ? shape.join('×') : '수 하나');
  return {
    id: `${view.file.name}|${view.file.size}`, name: view.file.name, size: view.file.size, format: view.file.format, when,
    layers: view.total.layers, weighted: view.total.weighted, params: view.total.params, bytes: view.total.bytes,
    types: view.types.map(({ name, bytes }) => [name, bytes]),
    tensors: view.tensors.filter(({ learned }) => learned).slice(0, LIMIT).map(({ name, shape, type }) => [name, `${text(shape)} ${type}`]),
    flows: view.layers.filter(({ name, outputs }) => name && outputs[0]?.values[0]?.shape?.length).slice(0, LIMIT).map(({ name, outputs }) => [name, text(outputs[0].values[0].shape)]),
  };
}

export async function remember(view) {
  const model = digest(view);
  memory = [model, ...memory.filter(({ id }) => id !== model.id)];
  await run('readwrite', (table) => table.put(model));
  const models = await listModels();
  for (const old of models.slice(KEEP)) await removeModel(old.id);
  return model;
}

/** 이름으로 짝을 지어 모양이 달라진 것과 한쪽에만 있는 것을 찾는다. */
export function compare(first, second) {
  const other = new Map(second.tensors);
  const mine = new Map(first.tensors);
  const changed = [];
  const onlyA = [];
  let same = 0;
  for (const [name, text] of mine) {
    if (!other.has(name)) onlyA.push({ name, text });
    else if (other.get(name) === text) same += 1;
    else changed.push({ name, from: text, to: other.get(name) });
  }
  const onlyB = [...other].filter(([name]) => !mine.has(name)).map(([name, text]) => ({ name, text }));
  const flow = new Map(second.flows);
  const flows = first.flows.filter(([name, text]) => flow.has(name) && flow.get(name) !== text).map(([name, text]) => ({ name, from: text, to: flow.get(name) }));
  return { same, changed, onlyA, onlyB, flows };
}
