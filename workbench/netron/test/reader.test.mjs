import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { decodeBytes, inspectTensor, ModelError, nameTree, openModel, toNpy } from '../../../web/network/reader.js';
import * as base from '../../../web/network/netron/base.js';
import { bytesFile, diskFile, example, expected, fixture, safetensors } from './files.mjs';

const quantized = JSON.parse(readFileSync(fixture('quantized.json'), 'utf8'));

const close = (value, wanted, name) => assert.ok(Math.abs(value - wanted) <= Math.max(1e-6, Math.abs(wanted) * 2e-6), `${name}: ${value} != ${wanted}`);

for (const [name, wanted] of Object.entries(expected)) {
  test(`${name}: 층 수, 매개변수 수, 자료형별 용량, 값이 파이썬으로 센 것과 같다`, async () => {
    const path = existsSync(example(name)) ? example(name) : fixture(name);
    const { view, tensors } = await openModel([diskFile(path)]);
    if (wanted.layers !== null) assert.equal(view.total.layers, wanted.layers);
    assert.equal(view.total.weighted, wanted.weighted);
    assert.equal(view.total.params, wanted.params);
    assert.equal(view.total.constants, wanted.constants);
    assert.equal(view.total.tensors, wanted.tensors);
    assert.deepEqual(Object.fromEntries(view.types.map(({ name: type, bytes }) => [type, bytes]).sort()), Object.fromEntries(Object.entries(wanted.types).sort()));
    // 이름이 형식마다 조금씩 다르므로 첫 네 값으로 짝을 찾아 통계를 견준다.
    const seen = [];
    for (const [index, info] of view.tensors.entries()) if (info.learned) seen.push({ info, stats: await inspectTensor(tensors[index], info, base) });
    for (const [key, want] of Object.entries(wanted.stats)) {
      const twin = seen.find(({ info, stats }) => stats.min <= want.max && Math.abs(stats.min - want.min) < 1e-5 && Math.abs(stats.max - want.max) < 1e-5 && Math.abs(stats.mean - want.mean) < 1e-5 && info.count === stats.count);
      assert.ok(twin, `${key}의 값을 찾지 못했다`);
      close(twin.stats.deviation, want.deviation, key);
      const first = twin.stats.plane.table.flat().slice(0, Math.min(4, twin.stats.plane.table[0].length));
      first.forEach((value, index) => close(value, want.first[index], `${key}[${index}]`));
    }
  });
}

const open = (...files) => openModel(files);
const message = async (files, pattern) => {
  let shown;
  try { await openModel(files); } catch (error) { shown = error; }
  assert.ok(shown instanceof ModelError, `알아볼 수 있는 오류가 아니다: ${shown?.stack}`);
  assert.match(shown.message, pattern);
  return shown;
};
const cut = (file, size, name = file.name) => bytesFile(name, file.readSync(0, size));
const f32 = (...values) => new Uint8Array(new Float32Array(values).buffer);

test('이름 묶음: 번호만 다르고 속이 같은 블록은 하나로 접고, 함께 쓰는 값은 한 번만 센다', async () => {
  const { view } = await open(diskFile(example('tiny-transformer.safetensors')));
  const { nodes, edges } = nameTree(view, 0);
  const block = nodes.find(({ repeat }) => repeat === 4);
  assert.equal(block.name, '0 … 3');
  assert.equal(nodes[0].params, view.total.params);
  assert.equal(nodes.find(({ name }) => name === 'q_proj').twins.length, 4);
  assert.equal(edges.length, nodes.length - 1);
  const shared = await open(diskFile(fixture('shared.pt')));
  assert.equal(nameTree(shared.view, 0).nodes[0].params, shared.view.total.params);
  assert.equal(shared.view.total.shared, 1);
  const chain = await open(diskFile(fixture('sequential.pt')));
  assert.deepEqual(chain.view.layers.map(({ type }) => type), ['Conv2d', 'BatchNorm2d', 'ReLU', 'Flatten', 'Linear']);
  assert.equal(nameTree(chain.view, 0).nodes.length, 6);
});

test('연결: 어텐션 예제에서 입력 x는 질의, 키, 값, 잔차 네 곳으로 간다', async () => {
  const { view } = await open(diskFile(example('attention-6heads.onnx')));
  const [graph] = view.graphs;
  const name = (id) => view.layers[id].name;
  assert.deepEqual(graph.edges.filter(({ from }) => from.port === 'in').map(({ to }) => name(to.node)).sort(), ['key', 'query', 'residual', 'value']);
  assert.deepEqual(graph.edges.filter(({ to }) => to.node !== undefined && name(to.node) === 'residual').map(({ name: value, shape }) => [value, shape]), [['x', [1, 5, 96]], ['joined', [1, 5, 96]]]);
  const lite = await open(diskFile(example('feedforward-int8.tflite')));
  assert.equal(lite.view.graphs[0].edges.length, 5);
  assert.ok(!JSON.stringify(lite.view).includes('\\n'));
});

test('나뉜 safetensors: 차례 파일이 있을 때, 없을 때, 한 조각만 골랐을 때', async () => {
  const whole = { 'a.weight': { dtype: 'F32', shape: [2, 2], bytes: f32(1, 2, 3, 4) }, 'b.weight': { dtype: 'F32', shape: [3], bytes: f32(5, 6, 7) } };
  const first = safetensors('model-00001-of-00002.safetensors', { 'a.weight': whole['a.weight'] });
  const second = safetensors('model-00002-of-00002.safetensors', { 'b.weight': whole['b.weight'] });
  const index = bytesFile('model.safetensors.index.json', new TextEncoder().encode(JSON.stringify({ metadata: { total_size: 28 }, weight_map: { 'a.weight': first.name, 'b.weight': second.name } })));
  for (const files of [[first, second], [second, first], [index, first, second]]) {
    const { view, tensors } = await open(...files);
    assert.equal(view.total.params, 7);
    assert.equal(view.total.layers, 2);
    assert.equal(view.file.files, files.length);
    assert.deepEqual(view.file.notes, []);
    const at = view.tensors.findIndex(({ name }) => name === 'b.weight');
    assert.deepEqual((await inspectTensor(tensors[at], view.tensors[at], base)).plane.table, [[5, 6, 7]]);
  }
  const { view } = await open(first);
  assert.equal(view.total.params, 4);
  assert.match(view.file.notes[0], /2개로 나뉜 파일 가운데 1번째 것만/);
  await message([index, first], /model-00002-of-00002\.safetensors/);
});

test('잘못된 파일: 무엇이 틀렸는지 알려 준다', async () => {
  const text = (name, value) => bytesFile(name, new TextEncoder().encode(value));
  await message([bytesFile('model.onnx', new Uint8Array(0))], /빈 파일/);
  await message([text('model.safetensors', 'version https://git-lfs.github.com/spec/v1\noid sha256:0\nsize 5\n')], /Git LFS/);
  await message([text('model.onnx', '<!DOCTYPE html><html></html>')], /웹 페이지/);
  await message([text('note.txt', '안녕하세요')], /여는 형식이 아닙니다/);
  await message([text('model.gguf', 'not a gguf file at all')], /GGUF/);
  const table = diskFile(example('tiny-transformer.safetensors'));
  await message([cut(table, 90000)], /중간에서 끝납니다/);
  await message([cut(table, 700)], /앞부분/);
  for (const name of ['attention-6heads.onnx', 'feedforward-float32.tflite', 'feedforward.pt', 'feedforward.keras', 'tiny-llama.gguf']) {
    const whole = diskFile(example(name));
    for (const part of [40, 0.3, 0.7]) await message([cut(whole, part < 1 ? Math.floor(whole.size * part) : part)], /[가-힣]/);
  }
  const noise = new Uint8Array(4096).map((_, index) => (index * 7919 + 31) % 251);
  for (const name of ['a.onnx', 'a.tflite', 'a.pt', 'a.h5', 'a.keras', 'a.gguf', 'a.safetensors', 'a.bin']) await message([bytesFile(name, noise)], /[가-힣]/);
});

test('2GB가 넘는 파일: 필요한 곳만 읽는다', async () => {
  const size = 2 ** 31 + 4096;
  const count = size / 4;
  const header = new TextEncoder().encode(JSON.stringify({ 'big.weight': { dtype: 'F32', shape: [count / 1024, 1024], data_offsets: [0, size] }, 'last.weight': { dtype: 'F32', shape: [2], data_offsets: [size, size + 8] } }));
  let read = 0;
  const head = new Uint8Array(8 + header.length);
  new DataView(head.buffer).setBigUint64(0, BigInt(header.length), true);
  head.set(header, 8);
  const tail = f32(0.25, -4);
  const file = {
    name: 'big.safetensors', size: head.length + size + 8,
    readSync(start, end) {
      read += end - start;
      const out = new Uint8Array(end - start);
      for (let at = start; at < Math.min(end, head.length); at += 1) out[at - start] = head[at];
      for (let at = Math.max(start, head.length + size); at < end; at += 1) out[at - start] = tail[at - head.length - size];
      return out;
    },
  };
  const { view, tensors } = await open(file);
  assert.equal(view.total.params, count + 2);
  assert.ok(read < 2 ** 21, `여는 데 ${read}바이트를 읽었다`);
  const at = view.tensors.findIndex(({ name }) => name === 'last.weight');
  assert.deepEqual((await inspectTensor(tensors[at], view.tensors[at], base)).plane.table, [[0.25, -4]]);
  const big = 1 - at;
  let steps = 0;
  assert.equal(await inspectTensor(tensors[big], view.tensors[big], base, () => { steps += 1; return steps < 3; }), null, '세다가 멈출 수 있다');
  assert.equal(steps, 3);
});

test('GGUF의 묶음 양자화 열 가지를 gguf-py와 같은 값으로 되돌린다', () => {
  for (const [type, { raw, values }] of Object.entries(quantized)) {
    const seen = decodeBytes(type, Uint8Array.from(raw.match(/../g), (pair) => Number.parseInt(pair, 16)), true);
    assert.equal(seen.length, values.length, type);
    values.forEach((value, index) => assert.ok(Math.abs(seen[index] - value) <= 2e-6 * Math.max(1, Math.abs(value)), `${type}[${index}]: ${seen[index]} != ${value}`));
  }
});

test('NPY로 저장한 값은 머리글의 자료형, 모양과 크기가 맞는다', async () => {
  const { view, tensors } = await open(diskFile(example('feedforward.onnx')));
  const at = view.tensors.findIndex(({ name }) => name === 'project.weight');
  const blob = toNpy(tensors[at], view.tensors[at], base);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const length = bytes[8] | (bytes[9] << 8);
  assert.equal((10 + length) % 64, 0);
  assert.match(new TextDecoder('latin1').decode(bytes.subarray(10, 10 + length)), /'descr': '<f4', 'fortran_order': False, 'shape': \(128, 32\)/);
  assert.equal(bytes.length, 10 + length + 128 * 32 * 4);
});
