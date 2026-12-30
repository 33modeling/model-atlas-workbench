// 웹 서버 없이 폴더의 파일을 그대로 건네며 화면을 시험한다. 크롬 위치는 CHROME_PATH, 시험할 폴더는 SITE로 바꾼다.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const site = process.env.SITE ?? join(dirname(fileURLToPath(import.meta.url)), '../../../web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm' };
export const HOME = 'https://atlas.test/model-atlas-workbench/';

export async function launch() {
  const executablePath = process.env.CHROME_PATH ?? ['/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  return chromium.launch({ executablePath, args: ['--enable-unsafe-swiftshader'] });
}

/** 화면 하나를 연다. problems에는 화면 오류, 콘솔 오류, 밖으로 나가는 요청, 없는 파일이 쌓인다. */
export async function visit(browser, width, { path = '', context: options = {} } = {}) {
  const context = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 800 }, locale: 'ko-KR', deviceScaleFactor: 1, hasTouch: width < 600, isMobile: width < 600, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], ...options });
  const problems = [];
  const asked = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === 'blob:' || url.protocol === 'data:') return route.continue();
    if (!url.href.startsWith(HOME)) { problems.push(`밖으로 나가는 요청 ${url.href}`); return route.abort(); }
    let file = normalize(decodeURIComponent(url.pathname.slice(new URL(HOME).pathname.length)));
    if (file === '.' || file.endsWith('/')) file = join(file, 'index.html');
    const full = join(site, file);
    asked.push(file);
    if (!existsSync(full)) { if (file !== 'favicon.ico') problems.push(`없는 파일 ${file}`); return route.fulfill({ status: 404, body: '' }); }
    return route.fulfill({ body: readFileSync(full), contentType: TYPES[extname(full)] ?? 'application/octet-stream' });
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => problems.push(`화면 오류 ${error.stack ?? error}`));
  page.on('console', (message) => { if (message.type() === 'error' && !/favicon/.test(message.location().url)) problems.push(`콘솔 오류 ${message.text()} ${message.location().url}`); });
  await page.goto(HOME + path, { waitUntil: 'load' });
  return { context, page, problems, asked };
}

/** 가로로 넘친 것과, 손가락으로 누르기에 낮은 단추 */
export const layoutProblems = (page) => page.evaluate(() => {
  const found = [];
  const width = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > width) found.push(`가로 넘침 ${document.documentElement.scrollWidth} > ${width}`);
  for (const element of document.querySelectorAll('#network :is(button,select,input:not([type=file]),summary), #views a')) {
    const box = element.getBoundingClientRect();
    if (!box.width || !element.checkVisibility()) continue;
    if (box.height < 43.5) found.push(`낮은 단추 ${element.id || element.textContent.slice(0, 20)} ${box.height.toFixed(1)}`);
    if (box.right > width + 0.5 && !element.closest('.cells')) found.push(`넘친 단추 ${element.textContent.slice(0, 20)} ${box.right.toFixed(0)}`);
  }
  return found;
});
