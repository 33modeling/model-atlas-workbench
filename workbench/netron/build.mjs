// 모델 파일을 읽는 코드를 web/network/netron/에 만든다.
//   git clone --depth 1 https://github.com/lutzroeder/netron <폴더>
//   cd workbench/netron && npm ci --ignore-scripts && node build.mjs <폴더>
// 원본의 화면(view.js, browser.js), 사용 통계, 다른 형식의 코드는 쓰지 않는다. 고친 곳은 아래 patches뿐이다.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '../../web/network/netron');
const checkout = process.argv[2];
if (!checkout) { console.error('netron을 내려받은 폴더를 적어 주세요: node build.mjs <폴더>'); process.exit(2); }
const source = join(checkout, 'source');
const commit = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const { version } = JSON.parse(readFileSync(join(checkout, 'package.json'), 'utf8'));

// 여러 형식이 함께 쓰는 파일은 따로 두고, 형식마다 쓰는 파일은 하나로 묶는다.
const shared = ['base', 'text', 'json', 'protobuf', 'flatbuffers', 'zip', 'python', 'hdf5', 'dagre'];
const formats = {
  onnx: { modules: ['onnx-proto', 'onnx-schema'], metadata: 'onnx-metadata.json' },
  tflite: { modules: ['tflite-schema'], metadata: 'tflite-metadata.json' },
  keras: { modules: ['keras-proto'], metadata: 'keras-metadata.json' },
  pytorch: { modules: ['pytorch-proto', 'pytorch-schema'], metadata: 'pytorch-metadata.json' },
  safetensors: { modules: [] },
  gguf: { modules: [], metadata: 'gguf-metadata.json' },
};

/** 화면에 쓰지 않는 영어 설명, 예제, 형식 제약을 뺀다. 이름, 종류, 입력과 출력, 기본값만 남는다. */
const unused = new Set(['description', 'examples', 'type_constraints', 'min_input', 'max_input', 'min_output', 'max_output', 'inputs_range', 'outputs_range', 'status', 'references', 'support_level', 'summary', 'code']);
const trim = (value) => Array.isArray(value) ? value.map(trim)
  : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).filter(([key]) => !unused.has(key)).map(([key, item]) => [key, trim(item)]))
    : value;

const cut = (text, start, end) => {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from);
  if (from < 0 || to < 0) throw new Error(`원본이 바뀌어 뺄 곳을 찾지 못했습니다: ${start}`);
  return text.slice(0, from) + text.slice(to + end.length);
};
const swap = (text, from, to) => {
  if (text.split(from).length !== 2) throw new Error(`원본이 바뀌어 고칠 곳을 찾지 못했습니다: ${from}`);
  return text.replace(from, () => to);
};
const patches = {
  // 묶음 양자화된 값도 읽을 수 있도록 원본 바이트를 남긴다.
  'gguf.js': (text) => swap(text, 'this.quantization = { type: type.name.toLowerCase() };', 'this.quantization = { type: type.name.toLowerCase() };\n            this.raw = tensor.data;'),
  // 사용 통계를 보내는 코드와 확장자 목록을 뺀다.
  'base.js': (text) => cut(cut(cut(cut(text, 'base.Telemetry = class {', '\n};\n'), 'base.Metadata = class {', '\n};\n'), 'export const Telemetry', ';\n'), 'export const Metadata', ';\n'),
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const banner = `/* netron ${version} ${commit.slice(0, 12)} | Copyright (c) Lutz Roeder | MIT, LICENSE.txt */`;
const load = {
  name: 'netron',
  setup(task) {
    task.onResolve({ filter: /^\.\// }, ({ path, importer }) => {
      const name = path.slice(2).replace(/\.js$/, '');
      if (shared.includes(name) && importer) return { path: `./${name}.js`, external: true };
      return { path: join(source, path.endsWith('.js') || path.endsWith('.json') ? path.slice(2) : `${name}.js`) };
    });
    // Node에서만 쓰는 갈래
    task.onResolve({ filter: /^(zlib|fs)$/ }, ({ path }) => ({ path, external: true }));
    task.onLoad({ filter: /\.js$/ }, ({ path }) => {
      const name = relative(source, path);
      const text = readFileSync(path, 'utf8');
      return { contents: patches[name] ? patches[name](text) : text, loader: 'js' };
    });
  },
};
const options = { bundle: true, minify: true, format: 'esm', target: 'es2022', charset: 'utf8', legalComments: 'none', banner: { js: banner }, plugins: [load], logLevel: 'warning', absWorkingDir: here };

for (const name of shared) await build({ ...options, stdin: { contents: `export * from './${name}.js';`, resolveDir: source, sourcefile: 'entry' }, outfile: join(out, `${name}.js`), plugins: [entry(name)] });
for (const [name, { modules, metadata }] of Object.entries(formats)) {
  const data = metadata ? JSON.stringify(trim(JSON.parse(readFileSync(join(source, metadata), 'utf8')))) : '';
  const contents = `export { ModelFactory } from './${name}.js';
${modules.map((file, index) => `import * as part${index} from './${file}.js';`).join('\n')}
export const modules = { ${modules.map((file, index) => `'./${file}': part${index}`).join(', ')} };
export const assets = { ${metadata ? `'${metadata}': ${JSON.stringify(data)}` : ''} };`;
  await build({ ...options, stdin: { contents, resolveDir: source, sourcefile: 'entry' }, outfile: join(out, `${name}.js`) });
}

/** 함께 쓰는 파일을 스스로 묶을 때만 자기 자신을 밖으로 빼지 않는다. */
function entry(self) {
  return {
    name: 'entry',
    setup(task) {
      load.setup({
        onLoad: (...args) => task.onLoad(...args),
        onResolve: (options, callback) => task.onResolve(options, (args) => (args.importer === 'entry' || args.importer.endsWith('/entry') ? { path: join(source, `${self}.js`) } : callback(args))),
      });
    },
  };
}

const sizes = {};
const { readdirSync, statSync } = await import('node:fs');
for (const name of readdirSync(out).sort()) sizes[name] = statSync(join(out, name)).size;
writeFileSync(join(out, 'files.js'), `// workbench/netron/build.mjs가 쓴다. 내려받을 크기를 보일 때 쓴다.\nexport const NETRON = ${JSON.stringify({ version, commit })};\nexport const SIZES = ${JSON.stringify(sizes)};\n`);
console.log(sizes, Object.values(sizes).reduce((sum, size) => sum + size, 0));
