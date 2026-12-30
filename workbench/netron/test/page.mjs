// 화면을 처음부터 끝까지 눌러 본다: npm run test:page (폭 하나만 보려면 WIDTH=390, 사진을 남기려면 SHOTS=<폴더>)
import assert from 'node:assert/strict';
import { closeSync, ftruncateSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { launch, layoutProblems, visit } from './browser.mjs';
import { expected, safetensors } from './files.mjs';

let browser;
let folder;
before(async () => { browser = await launch(); folder = mkdtempSync(join(tmpdir(), 'atlas-')); });
after(async () => { await browser?.close(); rmSync(folder, { recursive: true, force: true }); });

const text = (value) => new TextEncoder().encode(value);
const f32 = (...values) => new Uint8Array(new Float32Array(values).buffer);
const upload = ({ name, size, readSync }) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(readSync(0, size)) });

/** 머리글과 맨 끝 값만 쓰고 가운데는 비워 둔 2GB 넘는 파일 */
function huge(path) {
  const size = 2 ** 31 + 1024 * 1024;
  const header = text(JSON.stringify({ 'big.weight': { dtype: 'F32', shape: [size / 4096, 1024], data_offsets: [0, size] }, 'last.weight': { dtype: 'F32', shape: [2, 2], data_offsets: [size, size + 16] } }));
  const file = openSync(path, 'w');
  const length = new Uint8Array(8);
  new DataView(length.buffer).setBigUint64(0, BigInt(header.length), true);
  writeSync(file, length);
  writeSync(file, header);
  ftruncateSync(file, 8 + header.length + size + 16);
  writeSync(file, f32(1, 2, 3, 4), 0, 16, 8 + header.length + size);
  closeSync(file);
  return size / 4 + 4;
}

for (const width of process.env.WIDTH ? [Number(process.env.WIDTH)] : [390, 1280]) {
  test(`폭 ${width}: 신경망 모델 화면`, { timeout: 170000 }, async (t) => {
    const { page, context, problems, asked } = await visit(browser, width);
    const shot = async (name, options) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}-${width}.png`), ...options }); };
    const started = Date.now();
    // 한 단계가 틀려도 다음 단계까지 보고 끝에서 한꺼번에 알린다.
    const failures = [];
    const stage = async (name, action) => {
      try { await action(); } catch (error) {
        failures.push(`${name}: ${error.stack ?? error}`);
        await shot(`atlas-fail-${failures.length}`, { fullPage: true }).catch(() => {});
      }
      t.diagnostic(`${((Date.now() - started) / 1000).toFixed(1)}초 ${name}`);
    };
    const root = page.locator('#network');
    const detail = page.locator('#net-detail');
    const drawn = () => page.waitForFunction(() => document.querySelector('.net-wait')?.hidden && !document.querySelector('#net-structure').hidden);
    const opened = async (name) => { await page.waitForFunction((wanted) => document.querySelector('#net-summary h2')?.textContent === wanted, name); await drawn(); };
    const example = async (name) => { await root.locator(`[data-example="${name}"]`).click(); await opened(name); };
    const download = async (action) => { const [file] = await Promise.all([page.waitForEvent('download'), action()]); return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) }; };
    const fits = async (where) => {
      assert.deepEqual(await layoutProblems(page), [], where);
      assert.doesNotMatch(await page.locator('body').innerText(), /\[object |undefined|NaN/, where);
    };
    page.setDefaultTimeout(20000);

    // 처음 화면은 전과 같고, 신경망 코드는 아직 받지 않는다.
    await stage('화면 열기', async () => {
      assert.ok(await page.locator('#file').isVisible());
      assert.ok(!asked.some((name) => /network\/(network\.js|reader|worker|netron)/.test(name)), asked.join(' '));
      await page.locator('#views a', { hasText: '신경망 모델' }).click();
      await root.locator('#net-open').waitFor();
      assert.ok(!(await page.locator('#file').isVisible()));
      await fits('처음 화면');
      await shot('atlas-home', { fullPage: true });
    });

    await stage('예제 열기', async () => {
      await example('attention-6heads.onnx');
      const tiles = await root.locator('.tile strong').allTextContents();
      assert.deepEqual(tiles.slice(0, 2), ['27,648', '16']);
      assert.equal(await root.locator('#net-top li').count(), 3);
      assert.match(await root.locator('#net-types li').first().textContent(), /float32 32비트 실수.*99\.9%/);
      assert.match(page.url(), /#network\/attention-6heads\.onnx$/);
      await fits('요약과 그림');
      await shot('atlas-attention', { fullPage: true });
    });

    // 큰 층을 누르면 그림에서 골라지고, 값을 볼 수 있다.
    await stage('층과 값', async () => {
      await root.locator('#net-top button').first().click();
      assert.match(await detail.locator('h3').textContent(), /행렬 곱 MatMul/);
      assert.match(await detail.textContent(), /query.*매개변수 9,216개/s);
      await detail.getByRole('button', { name: '값 보기' }).first().click();
      await detail.locator('.stats').waitFor();
      const digits = (value) => String(Number(value.toPrecision(4))).replace('-', '−');
      const { min, max } = expected['attention-6heads.onnx'].stats['query.weight'];
      assert.deepEqual((await detail.locator('.stats dd').allTextContents()).slice(0, 2), [digits(min), digits(max)]);
      assert.equal(await detail.locator('.plot span').count(), 24);
      assert.equal(await detail.locator('.cells td').count(), 64);
      await fits('값 보기');
      await shot('atlas-values');
      if (width < 600) { await detail.locator('.heat').scrollIntoViewIfNeeded(); await shot('atlas-values-low'); }
      await detail.getByRole('button', { name: '보이는 값 복사' }).click();
      await detail.getByText('보이는 값을 복사했습니다.').waitFor();
      assert.equal((await page.evaluate(() => navigator.clipboard.readText())).split('\n').length, 8);
      const npy = await download(() => detail.getByRole('button', { name: 'NPY로 저장' }).click());
      assert.deepEqual([npy.name, npy.bytes.length], ['query.weight.npy', 128 + 96 * 96 * 4]);
    });

    // 그림: 키보드, 찾기, 크기, 손가락(마우스)으로 고르기
    await stage('그림', async () => {
      const canvas = page.locator('#net-canvas');
      await canvas.focus();
      await page.keyboard.press('ArrowDown');
      assert.match(await detail.locator('h3').textContent(), /모양 바꾸기 Reshape/);
      await page.getByRole('searchbox', { name: '그림에서 층 찾기' }).fill('softmax');
      await page.keyboard.press('Enter');
      assert.match(await detail.locator('h3').textContent(), /소프트맥스 Softmax/);
      const scale = async () => Number.parseInt(await page.locator('#net-scale').textContent(), 10);
      const before = await scale();
      await page.getByRole('button', { name: '크게' }).click();
      await page.waitForFunction((old) => Number.parseInt(document.querySelector('#net-scale').textContent, 10) > old, before);
      await page.getByRole('button', { name: '그림 전체를 한 화면에' }).click();
      await page.waitForFunction((old) => Number.parseInt(document.querySelector('#net-scale').textContent, 10) < old, before);
      await detail.getByRole('button', { name: '층 설명 닫기' }).click();
      await canvas.scrollIntoViewIfNeeded();
      const area = await canvas.boundingBox();
      const poke = async (x, y) => (width < 600 ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
      let hit = false;
      for (let row = 1; row < 12 && !hit; row += 1) { await poke(area.x + area.width / 2, area.y + (area.height * row) / 12); hit = await detail.locator('h3').count() > 0; }
      assert.ok(hit, '그림에서 층을 누르면 설명이 나온다');
      const png = await download(() => page.locator('#net-png').click());
      assert.deepEqual([...png.bytes.subarray(1, 4)], [...text('PNG')]);
      const svg = await download(() => page.locator('#net-svg').click());
      // SVG paths and their tensor dimensions precede layer labels.
      assert.match(svg.bytes.toString(), />Softmax<\/text>/);
      assert.match(svg.bytes.toString(), />1×6×5×5<\/text>/);
      assert.equal(svg.name, 'attention-6heads.onnx-구조.svg');
      await page.getByRole('button', { name: '넓게 보기' }).click();
      await fits('넓게 보기');
      await shot('atlas-wide');
      await page.getByRole('button', { name: '돌아가기' }).click();
    });

    await stage('표와 요약', async () => {
      const csv = await download(() => page.locator('#net-csv').click());
      assert.equal(csv.bytes.toString().trim().split('\r\n').length, 17);
      await page.locator('#net-copy').click();
      await page.getByText('요약을 복사했습니다.').waitFor();
      assert.match(await page.evaluate(() => navigator.clipboard.readText()), /매개변수 27,648개.*가장 큰 층/s);
    });

    await stage('견주기와 과제', async () => {
      const heads = page.locator('#net-task-heads');
      await heads.getByRole('button', { name: '두 예제를 열어 견주기' }).click();
      await opened('attention-8heads.onnx');
      await page.locator('#net-table').getByText('이름과 모양이 같은 가중치가 3개 있습니다. 다른 가중치는 없습니다.').waitFor();
      assert.match(await page.locator('#net-compare').textContent(), /1×5×8×12 → 1×5×6×16|1×5×6×16 → 1×5×8×12/);
      await fits('견주기');
      await page.locator('#net-compare').scrollIntoViewIfNeeded();
      await shot('atlas-compare');
      await heads.getByRole('button', { name: '확인' }).click();
      assert.equal(await heads.locator('.said').textContent(), '답을 적으세요.');
      await heads.locator('input').fill('6912');
      await heads.getByRole('button', { name: '확인' }).click();
      assert.match(await heads.locator('.said').textContent(), /아직 아닙니다/);
      await heads.locator('input').fill('27,648');
      await page.keyboard.press('Enter');
      assert.match(await heads.locator('.said').textContent(), /맞습니다/);
      await page.locator('#net-task-residual').getByRole('button', { name: '예제 열기' }).click();
      await opened('feedforward.onnx');
      await detail.getByText('128×32').first().waitFor();
    });

    // 이름만 있는 파일: 접힌 블록
    await stage('다른 형식', async () => {
      await example('tiny-transformer.safetensors');
      await page.getByRole('searchbox', { name: '그림에서 층 찾기' }).fill('0 … 3');
      await page.keyboard.press('Enter');
      assert.match(await detail.textContent(), /속이 똑같은 묶음 4개를 하나로 접었습니다. 하나에 매개변수가 12,352개씩/);
      await page.locator('#net-structure').scrollIntoViewIfNeeded();
      await shot('atlas-tree');
      await fits('이름 묶음');
      await page.getByRole('searchbox', { name: '층 목록에서 찾기' }).fill('q_proj');
      await page.locator('#net-layers').getByText('4개를 찾았습니다.').waitFor();
      for (const name of ['tiny-llama.gguf', 'feedforward-int8.tflite', 'feedforward.keras', 'feedforward-traced.pt']) await example(name);
    });

    // 자기 파일: 나뉜 파일, 잘못된 파일, 2GB 넘는 파일, 끌어다 놓기
    await stage('자기 파일', async () => {
      const input = page.locator('#net-file');
      await input.setInputFiles([
        upload(safetensors('model-00001-of-00002.safetensors', { 'a.weight': { dtype: 'F32', shape: [2, 2], bytes: f32(1, 2, 3, 4) } })),
        upload(safetensors('model-00002-of-00002.safetensors', { 'b.weight': { dtype: 'F32', shape: [3], bytes: f32(5, 6, 7) } })),
      ]);
      await opened('model-00001-of-00002.safetensors');
      assert.match(await root.locator('.tiles').textContent(), /매개변수7.*파일 2개/);
      assert.match(page.url(), /#network$/);
      await input.setInputFiles([{ name: 'broken.onnx', mimeType: '', buffer: Buffer.from('<!DOCTYPE html><html>') }]);
      await root.locator('.net-status.wrong').waitFor();
      assert.match(await root.locator('.net-status').textContent(), /웹 페이지/);
      assert.equal(await root.locator('#net-summary h2').textContent(), 'model-00001-of-00002.safetensors', '틀린 파일을 넣어도 보던 모델은 남는다');
      const path = join(folder, 'big.safetensors');
      const count = huge(path);
      await input.setInputFiles(path);
      await opened('big.safetensors');
      assert.match(await root.locator('.tiles').textContent(), new RegExp(`매개변수${count.toLocaleString('ko-KR')}`));
      await page.locator('#net-layers button', { hasText: 'last' }).click();
      await detail.getByRole('button', { name: '값 보기' }).first().click();
      await detail.locator('.cells td').first().waitFor();
      assert.deepEqual(await detail.locator('.cells td').allTextContents(), ['1', '2', '3', '4']);
      const bytes = [...safetensors('dropped.safetensors', { 'c.weight': { dtype: 'F32', shape: [2, 3], bytes: f32(1, 2, 3, 4, 5, 6) } }).readSync(0, 4096)];
      await page.evaluate((data) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([new Uint8Array(data)], 'dropped.safetensors'));
        document.querySelector('.net-drop').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
      }, bytes);
      await opened('dropped.safetensors');
    });

    // 편집 화면으로 보내고 이름을 바꿔도 연결이 남는다.
    await stage('편집 화면', async () => {
      const names = page.locator('#net-task-names');
      await names.getByRole('button', { name: '예제를 편집 화면으로 보내기' }).click();
      await page.locator('#editor').waitFor();
      assert.ok(!(await root.isVisible()));
      assert.equal(await page.locator('#elements option').count(), 18);
      await page.locator('#elements').selectOption({ label: 'scores' });
      await page.locator('#titleField').fill('점수');
      await page.getByRole('button', { name: '이름 적용' }).click();
      await page.locator('#elements').selectOption({ label: 'scale' });
      assert.match(await page.locator('#edges').textContent(), /← 1×6×5×5 점수/);
      await shot('atlas-editor');
      const qea = await download(() => page.locator('#save').click());
      assert.equal(qea.name, 'edited-attention-6heads.qea');
      await page.locator('#views a', { hasText: '신경망 모델' }).click();
      await names.locator('select').selectOption('0');
      await names.getByRole('button', { name: '확인' }).click();
      assert.match(await names.locator('.said').textContent(), /맞습니다/);
    });

    // 새로 고쳐도 과제와 요약이 남고, 예제 주소로 바로 열린다.
    await stage('다시 열기', async () => {
      await page.goto(page.url().replace(/#.*/, '#network/feedforward.onnx'));
      await page.reload();
      await opened('feedforward.onnx');
      await page.getByText('과제 5개 가운데 2개를 풀었습니다.').waitFor();
      assert.ok(await page.locator('#net-compare option').count() > 6);
      // 허브가 붙인 단원에서 예제로 가는 길
      const unit = page.locator('a[href="#network/task/heads"]');
      if (await unit.count()) {
        await page.evaluate(() => { location.hash = '#course-extension-unit-2'; });
        await unit.click();
        await page.waitForFunction(() => document.activeElement?.id === 'net-task-heads');
      }
      await page.goBack();
    });

    await context.close();
    assert.deepEqual([...failures, ...problems], []);
  });
}
