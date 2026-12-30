// 모델 파일을 읽고 값을 세는 일은 화면이 멈추지 않도록 여기서 한다. 파일은 이 기기 안에서만 읽는다.
import { ModelError, inspectTensor, openModel, toNpy } from './reader.js';
import { SIZES } from './netron/files.js';

let base = null;
let opened = { tensors: [], view: null };
let current = 0;
const breathe = () => new Promise((resolve) => { setTimeout(resolve); });

/** 형식을 읽는 코드를 받는다. 크기를 먼저 알려 화면이 무엇을 기다리는지 적게 한다. */
const code = (name) => {
  postMessage({ type: 'code', size: SIZES[`${name}.js`] ?? 0 });
  return import(`./netron/${name}.js`);
};

/** 고른 파일을 필요한 곳만 바로 읽는 모양으로 바꾼다. */
const wrap = (file) => {
  const reader = new FileReaderSync();
  return {
    name: file.name, size: file.size,
    readSync(start, end) {
      try { return new Uint8Array(reader.readAsArrayBuffer(file.slice(start, end))); } catch { throw new ModelError(`‘${file.name}’을 읽지 못했습니다. 파일이 옮겨졌거나 지워졌으면 다시 골라 주세요.`); }
    },
  };
};

const actions = {
  async open({ files }) {
    const total = files.reduce((sum, file) => sum + file.size, 0);
    let read = 0;
    let shown = 0;
    const onRead = (bytes) => {
      read += bytes;
      if (performance.now() - shown < 80) return;
      shown = performance.now();
      postMessage({ type: 'progress', done: Math.min(read, total), total });
    };
    base = await import('./netron/base.js');
    opened = await openModel(files.map(wrap), { load: code, onRead });
    return opened.view;
  },
  inspect({ index, id }) {
    return inspectTensor(opened.tensors[index], opened.view.tensors[index], base, async (done) => {
      postMessage({ type: 'step', id, done });
      await breathe();
      return current === id;
    });
  },
  npy: ({ index }) => toNpy(opened.tensors[index], opened.view.tensors[index], base),
  async layout({ nodes, edges, options }) {
    const dagre = await import('./netron/dagre.js');
    dagre.layout(nodes, edges, options, {});
    return { nodes: nodes.map(({ v, x, y }) => ({ v, x, y })), edges: edges.map(({ v, w, points, x, y }) => ({ v, w, points, x, y })) };
  },
};

onmessage = async ({ data }) => {
  current = data.id;
  try {
    const result = await actions[data.type](data);
    postMessage({ type: 'done', id: data.id, result });
  } catch (error) {
    if (!(error instanceof ModelError)) console.warn(error);
    postMessage({ type: 'failed', id: data.id, message: error instanceof ModelError ? error.message : '예상하지 못한 내용이 있어 끝까지 읽지 못했습니다.' });
  }
};
