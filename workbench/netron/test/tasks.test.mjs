import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { nameTree, openModel } from '../../../web/network/reader.js';
import { compare, digest } from '../../../web/network/compare.js';
import { TASKS } from '../../../web/network/tasks.js';
import { TONES, wordOf } from '../../../web/network/words.js';
import { diskFile, example } from './files.mjs';

const view = async (name) => (await openModel([diskFile(example(name))])).view;
const task = (id) => TASKS.find((item) => item.id === id);
const params = (model) => model.total.params;

test('과제 ‘헤드를 늘리면 가중치도 늘까’: 두 모델의 가중치 수가 같고 나눈 모양만 다르다', async () => {
  const [six, eight] = await Promise.all(['attention-6heads.onnx', 'attention-8heads.onnx'].map(view));
  assert.equal(params(six), params(eight));
  assert.equal(params(eight), task('heads').answer);
  const { same, changed, onlyA, onlyB, flows } = compare(digest(six), digest(eight));
  assert.deepEqual([same, changed, onlyA, onlyB], [3, [], [], []]);
  assert.deepEqual(flows.find(({ name }) => name === 'query_turn'), { name: 'query_turn', from: '1×6×5×16', to: '1×8×5×12' });
  assert.ok(flows.some(({ from, to }) => from === '1×5×6×16' && to === '1×5×8×12'));
  assert.ok(task('heads').check('27,648개') && !task('heads').check('27649'));
});

test('과제 ‘잔차로 더하기 직전의 모양’: project의 가중치와 더하는 두 값의 모양', async () => {
  const model = await view('feedforward.onnx');
  const project = model.layers.find(({ name }) => name === 'project');
  assert.equal(model.tensors[project.tensors[0]].shape.join('×'), task('residual').answer);
  const last = model.layers.find(({ name }) => name === 'residual').id;
  assert.deepEqual(model.graphs[0].edges.filter(({ to }) => to.node === last).map(({ shape }) => shape), [[1, 5, 32], [1, 5, 32]]);
  for (const text of ['128x32', '128 × 32', '128*32']) assert.ok(task('residual').check(text), text);
  assert.ok(!task('residual').check('32×128'));
});

test('과제 ‘8비트로 줄이면 몇 배 작아질까’: 33,408바이트와 8,832바이트', async () => {
  const [real, small] = await Promise.all(['feedforward-float32.tflite', 'feedforward-int8.tflite'].map(view));
  assert.deepEqual([real.total.bytes, small.total.bytes], [33408, 8832]);
  assert.deepEqual(small.types.map(({ name, bytes }) => [name, bytes]), [['int8', 8192], ['int32', 640]]);
  for (const text of ['3.8', '3.78배', '3,8']) assert.ok(task('bits').check(text), text);
  assert.ok(!task('bits').check('4'));
});

test('과제 ‘블록 하나에 든 매개변수’: 접힌 묶음을 네 개로 나눈 수', async () => {
  const model = await view('tiny-transformer.safetensors');
  const block = nameTree(model, 0).nodes.find(({ repeat }) => repeat === 4);
  assert.equal(block.params / 4, task('blocks').answer);
  assert.equal(4 * 32 ** 2 + 2 * 32 * 128 + 2 * 32, task('blocks').answer);
  assert.ok(task('blocks').check('12,352'));
});

test('과제에 쓰는 예제와 층은 모두 있고, 예제의 층 종류에는 모두 우리말 이름이 있다', async () => {
  const screen = readFileSync(new URL('../../../web/network/network.js', import.meta.url), 'utf8');
  const names = [...screen.matchAll(/^ {2}\['([\w.-]+)', '/gm)].map(([, name]) => name);
  assert.equal(names.length, 10);
  for (const { files } of TASKS) for (const name of files) assert.ok(names.includes(name), name);
  for (const name of names) {
    const model = await view(name);
    for (const layer of model.layers) {
      const word = wordOf(layer, model);
      assert.ok(word.name && word.text && TONES[word.tone], `${name}의 ${layer.type} ${layer.name}`);
    }
  }
});
