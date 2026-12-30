// 모델 파일을 읽어 화면이 쓰는 모양으로 바꾼다. 워커(worker.js)와 Node의 시험이 함께 쓴다.
// 형식마다 필요한 코드(netron/)는 그 형식을 열 때만 받는다. 파일 속 프로그램은 실행하지 않는다.

/** 사용자에게 그대로 보일 수 있는 오류 */
export class ModelError extends Error {
  constructor(message, missing) {
    super(message);
    if (missing) this.missing = missing;
  }
}

const number = (value) => Number(value).toLocaleString('ko-KR');

// -------------------------------------------------------------- 파일 읽기

const PAGE = 1 << 18;
const KEPT = 48;
const PIECE = 1 << 23;

/** 파일을 통째로 메모리에 올리지 않고 256KB 조각으로 읽어 최근 것만 남긴다. */
class Pages {
  constructor(file, onRead) {
    this.file = file;
    this.size = file.size;
    this.kept = new Map();
    this.onRead = onRead;
  }

  /** 큰 덩어리는 나눠 읽어 얼마나 읽었는지 알린다. */
  load(start, end) {
    if (end - start <= PIECE) {
      const bytes = this.file.readSync(start, end);
      this.onRead?.(bytes.length);
      return bytes;
    }
    const bytes = new Uint8Array(end - start);
    for (let at = start; at < end; at += PIECE) bytes.set(this.load(at, Math.min(end, at + PIECE)), at - start);
    return bytes;
  }

  page(index) {
    let page = this.kept.get(index);
    if (page) this.kept.delete(index);
    else page = this.load(index * PAGE, Math.min(this.size, (index + 1) * PAGE));
    this.kept.set(index, page);
    if (this.kept.size > KEPT) this.kept.delete(this.kept.keys().next().value);
    return page;
  }

  get(start, end) {
    if (end <= start) return new Uint8Array(0);
    const first = Math.floor(start / PAGE);
    if (end <= (first + 1) * PAGE) return this.page(first).subarray(start - first * PAGE, end - first * PAGE);
    if (end - start > PAGE * 4) return this.load(start, end);
    const bytes = new Uint8Array(end - start);
    for (let at = start; at < end;) {
      const index = Math.floor(at / PAGE);
      const stop = Math.min(end, (index + 1) * PAGE);
      bytes.set(this.page(index).subarray(at - index * PAGE, stop - index * PAGE), at - start);
      at = stop;
    }
    return bytes;
  }
}

/** netron이 쓰는 스트림. 자른 스트림도 같은 조각을 나눠 쓴다. */
export class FileStream {
  constructor(pages, start = 0, length = pages.size) {
    this.pages = pages;
    this.start = start;
    this.length = length;
    this.position = 0;
  }

  check(position) {
    if (position > this.length || position < 0) {
      const lack = this.start + position - this.pages.size;
      throw new ModelError(lack > 0
        ? `파일이 중간에서 끝납니다. 적힌 대로라면 ${number(lack)}바이트가 더 있어야 합니다. 내려받기가 끝까지 됐는지 확인해 주세요.`
        : '파일 안에 적힌 위치가 맞지 않습니다. 파일이 깨졌거나 내려받다가 바뀌었을 수 있습니다.');
    }
    return position;
  }

  stream(length) {
    const part = new FileStream(this.pages, this.start + this.position, length);
    this.skip(length);
    return part;
  }

  seek(position) { this.position = this.check(position >= 0 ? position : this.length + position); }
  skip(offset) { this.position = this.check(this.position + offset); }

  peek(length = this.length - this.position) {
    this.check(this.position + length);
    return this.pages.get(this.start + this.position, this.start + this.position + length);
  }

  read(length = this.length - this.position) {
    const bytes = this.peek(length);
    this.position += length;
    return bytes;
  }
}

// -------------------------------------------------------------- netron에 건네는 문맥

const starts = (bytes, signature) => signature.length <= bytes.length && signature.every((value, index) => value === undefined || bytes[index] === value);
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const HDF5 = [0x89, 0x48, 0x44, 0x46, 0x0d, 0x0a, 0x1a, 0x0a];
const OLD_TORCH = [0x80, undefined, 0x8a, 0x0a, 0x6c, 0xfc, 0x9c, 0x46, 0xf9, 0x20, 0x6a, 0xa8, 0x50, 0x19];
const LARGE = 0x7ffff000;

/** netron의 ModelFactory가 부르는 것만 갖춘 문맥. 원본 view.Context의 갈래를 우리 스트림에 맞춰 다시 쓴 것이다. */
class Context {
  constructor(session, identifier, stream) {
    this.session = session;
    this.identifier = identifier.split(/[\\/]/).pop();
    this.stream = stream;
    this.content = new Map();
    this.known = new Map();
  }

  set(type, value) { this.type = type; this.value = value; return type; }
  error(error) { this.session.warn(error); }
  async asset(name) { return this.session.format.assets[name]; }
  async metadata(name) { return new Metadata(JSON.parse(this.session.format.assets[name])); }
  async require(id) { return this.session.format.modules[id]; }

  async fetch(path) {
    const name = path.split(/[\\/]/).pop();
    const file = this.session.files.get(name);
    if (!file) throw new ModelError(`이 모델은 여러 파일로 나뉘어 있는데 ‘${name}’ 파일이 없습니다. 나뉜 파일을 모두 한꺼번에 골라 주세요.`, name);
    return new Context(this.session, name, this.session.stream(file));
  }

  context(identifier, stream) {
    return new Context(this.session, identifier, stream instanceof Uint8Array ? new this.session.base.BinaryStream(stream) : stream);
  }

  async peek(type) {
    if (this.content.has(type)) return this.content.get(type);
    this.content.set(type, undefined);
    const { stream, session } = this;
    if (!stream) return undefined;
    const position = stream.position;
    const head = stream.peek(Math.min(16, stream.length));
    const zip = starts(head, ZIP);
    const taken = starts(head, OLD_TORCH) || (type !== 'npz' && type !== 'zip' && zip) || (type !== 'hdf5' && starts(head, HDF5)) ||
      [...this.known.values()].some((tags) => tags.size > 0) || [...this.content.values()].some((value) => value !== undefined);
    if (!taken) {
      try {
        const value = await this.decode(type, head);
        if (value !== undefined && value !== null) this.content.set(type, value);
      } catch (error) {
        // 이 형식이 아니라는 뜻일 수 있다. 압축과 HDF5는 앞머리가 맞았으므로 까닭을 남긴다.
        if (type === 'hdf5' || type === 'zip' || type === 'pkl') this.content.set(type, undefined), session.failed = error;
      }
      stream.seek(position);
    }
    return this.content.get(type);
  }

  async decode(type, head) {
    const { stream, session } = this;
    switch (type) {
      case 'json': {
        if (stream.length > LARGE) return undefined;
        const first = stream.peek(Math.min(stream.length, 4096));
        if (!first.some((value) => value === 0x22 || value === 0x5b || value === 0x7b)) return undefined;
        return (await session.load('json')).TextReader.open(stream)?.read();
      }
      case 'pkl': {
        if (head[0] !== 0x80 || head[1] > 6) return undefined;
        const python = await session.load('python');
        const execution = new python.Execution();
        const unpickler = new (execution.__import__('pickle').Unpickler)(stream);
        const storages = new Map();
        unpickler.persistent_load = (saved) => {
          const [kind, Storage, key, , size] = saved;
          if (kind !== 'storage') throw new Error('persistent_load');
          if (!storages.has(key)) storages.set(key, new Storage(size));
          return storages.get(key);
        };
        return unpickler.load();
      }
      case 'hdf5': return (await session.load('hdf5')).File.open(stream)?.read();
      case 'zip': return (await session.load('zip')).Archive.open(stream, 'zip')?.entries;
      case 'flatbuffers.binary': return (await session.load('flatbuffers')).BinaryReader.open(stream);
      case 'npz': {
        const entries = await this.peek('zip');
        if (!(entries instanceof Map) || !entries.size || ![...entries.keys()].every((name) => name.endsWith('.npy'))) return undefined;
        const python = await session.load('python');
        const execution = new python.Execution();
        const io = execution.__import__('io');
        const numpy = execution.__import__('numpy');
        return new Map([...entries].map(([name, part]) => [name, numpy.load(new io.BytesIO(part))]));
      }
      default: return undefined; // tar, gzip, xml은 이 화면이 여는 형식에 쓰이지 않는다.
    }
  }

  async read(type, ...args) {
    const { stream, session } = this;
    switch (type) {
      case 'json': {
        const known = this.content.get('json');
        if (known) return known;
        const reader = (await session.load('json')).TextReader.open(stream);
        if (!reader) throw new ModelError('JSON으로 적힌 모델 설명을 읽지 못했습니다.');
        return reader.read();
      }
      case 'flatbuffers.binary': return (await session.load('flatbuffers')).BinaryReader.open(stream);
      case 'protobuf.binary': return (await session.load('protobuf')).BinaryReader.open(stream);
      case 'protobuf.text': return (await session.load('protobuf')).TextReader.open(stream);
      // 큰 파일을 통째로 읽지 않도록 조각으로 읽는 쪽을 쓴다.
      case 'binary': return stream.length > PAGE * 64 ? new session.base.StreamReader(stream) : session.base.BinaryReader.open(stream);
      case 'text': {
        const text = await session.load('text');
        return text.Reader.open(typeof args[0] === 'number' ? stream.peek(Math.min(stream.length, args[0])) : stream);
      }
      case 'text.decoder': return (await session.load('text')).Decoder.open(stream);
      default: return this.peek(type);
    }
  }

  async tags(type) {
    if (this.known.has(type)) return this.known.get(type);
    let tags = new Map();
    const { stream, session } = this;
    if (stream) {
      const position = stream.position;
      const head = stream.peek(Math.min(16, stream.length));
      const taken = starts(head, HDF5) || starts(head, OLD_TORCH) || starts(head, [0x50, 0x4b]) || starts(head, [0x1f, 0x8b]) ||
        (type !== 'pb+' && [...this.known.values()].some((value) => value.size > 0)) || [...this.content.values()].some((value) => value !== undefined);
      if (!taken && stream.length < LARGE) {
        try {
          const protobuf = await session.load('protobuf');
          if (type === 'pbtxt') tags = protobuf.TextReader.open(stream)?.signature() ?? tags;
          else if (type === 'pb') tags = protobuf.BinaryReader.open(stream).signature();
          else if (type === 'pb+') tags = protobuf.BinaryReader.open(stream).decode();
        } catch { tags = new Map(); }
        stream.seek(position);
      }
    }
    this.known.set(type, tags);
    return tags;
  }
}

/** 연산의 종류와 입력, 속성의 기본값을 적은 표 (원본 view.Metadata) */
class Metadata {
  constructor(types) {
    this.types = new Map();
    this.found = new Map();
    for (const type of types) {
      this.types.set(type.name, type);
      if (type.identifier !== undefined) this.types.set(type.identifier, type);
    }
  }

  type(name) {
    if (!this.types.has(name)) this.types.set(name, { name: String(name) });
    return this.types.get(name);
  }

  find(kind, type, name) {
    const key = `${kind}:${type}:${name}`;
    if (!this.found.has(key)) this.found.set(key, this.type(type)?.[kind]?.find?.((entry) => entry.name === name) ?? null);
    return this.found.get(key);
  }

  attribute(type, name) { return this.find('attributes', type, name); }
  input(type, name) { return this.find('inputs', type, name); }
}

// -------------------------------------------------------------- 열기

export const FORMATS = {
  onnx: { name: 'ONNX', needs: ['base', 'text', 'json', 'protobuf', 'flatbuffers', 'onnx'] },
  safetensors: { name: 'safetensors', needs: ['base', 'text', 'json', 'safetensors'] },
  gguf: { name: 'GGUF', needs: ['base', 'gguf'] },
  tflite: { name: 'TensorFlow Lite', needs: ['base', 'flatbuffers', 'zip', 'tflite'] },
  pytorch: { name: 'PyTorch', needs: ['base', 'text', 'json', 'zip', 'flatbuffers', 'python', 'pytorch'] },
  keras: { name: 'Keras', needs: ['base', 'text', 'json', 'zip', 'hdf5', 'python', 'keras'] },
};
export const ACCEPT = '.onnx,.ort,.safetensors,.gguf,.tflite,.lite,.pt,.pth,.bin,.ckpt,.ptl,.pt2,.keras,.h5,.hdf5,.json,.data,.onnx_data,.pb';
const KINDS = 'ONNX(.onnx), safetensors, GGUF, TensorFlow Lite(.tflite), PyTorch(.pt .pth .bin), Keras(.keras .h5)';

/** 앞머리와 이름으로 어느 형식을 차례로 해 볼지 정한다. */
function guess(name, stream) {
  const lower = name.toLowerCase();
  const head = stream.peek(Math.min(4096, stream.length));
  const text = String.fromCharCode(...head.subarray(0, 512));
  if (text.startsWith('version https://git-lfs')) throw new ModelError('모델이 아니라 Git LFS 안내 글만 든 파일입니다. 저장소에서 원본 파일을 다시 내려받아 주세요.');
  if (/^\s*<(!doctype|html)/i.test(text)) throw new ModelError('모델이 아니라 웹 페이지가 저장된 파일입니다. 내려받는 단추로 원본을 다시 받아 주세요.');
  if (text.startsWith('GGUF')) return ['gguf'];
  if (text.startsWith('TFL3', 4)) return ['tflite'];
  if (text.startsWith('ORTM', 4)) return ['onnx'];
  if (starts(head, HDF5)) return ['keras', 'pytorch'];
  if (starts(head, ZIP)) return lower.endsWith('.keras') ? ['keras'] : ['pytorch', 'keras'];
  if (head[0] === 0x80 && head[1] < 7) return ['pytorch', 'keras'];
  if (lower.endsWith('.safetensors') || lower.endsWith('.safetensors.index.json') || (head.length > 8 && head[8] === 0x7b && head[7] === 0)) return ['safetensors'];
  if (lower.endsWith('.bin.index.json')) return ['pytorch'];
  if (lower.endsWith('.gguf')) return ['gguf'];
  if (lower.endsWith('.tflite')) return ['tflite'];
  if (/^\s*[{[]/.test(text)) return ['safetensors', 'keras', 'onnx'];
  if (/\.(onnx|ort|pb|onnx_data|data)$/.test(lower)) return ['onnx'];
  return ['onnx', 'tflite'];
}

const SHARD = /^(.*)-(\d{5})-of-(\d{5})(\.\w+)$/;

/** 고른 파일 가운데 먼저 열 것을 정한다. 차례 파일이 있으면 그것부터, 없으면 큰 파일부터다. */
function lead(files) {
  const list = [...files.values()];
  const rank = (file) => {
    const name = file.name.toLowerCase();
    if (name.endsWith('.index.json')) return 0;
    if (name === 'config.json' || name === 'model.json') return 0;
    if (/\.(onnx|gguf|keras|tflite|h5|pt2?|pth|safetensors)$/.test(name)) return 1;
    if (/\.(bin|ckpt|pb|ort|ptl)$/.test(name)) return 2;
    return 3;
  };
  return list.sort((first, second) => rank(first) - rank(second) || (SHARD.test(first.name) && SHARD.test(second.name) ? first.name.localeCompare(second.name) : second.size - first.size))[0];
}

/** 까닭을 모르는 오류를 우리말로 바꾼다. 원본의 영어 글은 화면에 내보내지 않는다. */
export function explain(error, format) {
  if (error instanceof ModelError) return error;
  const message = String(error?.message ?? error);
  const name = FORMATS[format]?.name ?? '모델';
  const rules = [
    [/unexpected end|expected \d+ more bytes|end of file|out of range|offset is outside|invalid typed array length|premature/i, `${name} 파일이 중간에서 끝납니다. 내려받기가 끝까지 됐는지 확인해 주세요.`],
    [/central directory|zip|inflate|deflate|compression|huffman/i, `${name} 파일의 압축이 깨져 풀지 못했습니다. 파일을 다시 받아 주세요.`],
    [/out of memory|allocation failed|array buffer allocation/i, '메모리가 모자라 읽지 못했습니다. 다른 탭을 닫거나 더 작은 파일로 해 보세요.'],
    [/unsupported (tensor )?(data type|quantization)|not implemented/i, `이 ${name} 파일에는 아직 읽지 못하는 자료형이 들어 있습니다.`],
    [/unknown (function|type|operator)|unsupported (function|operator|module|class|node)|not supported/i, `이 ${name} 파일에는 아직 읽지 못하는 층이 들어 있습니다. 가중치만 저장한 파일이면 열 수 있습니다.`],
    [/could not be read|NotReadable|permission/i, '파일을 읽지 못했습니다. 파일을 옮기거나 지웠다면 다시 골라 주세요.'],
  ];
  const known = rules.find(([pattern]) => pattern.test(message));
  return Object.assign(new ModelError(known ? known[1] : `${name} 파일을 읽다가 앞뒤가 맞지 않는 곳을 만났습니다. 파일이 깨졌거나 이 화면이 모르는 새 판일 수 있습니다.`), { cause: error });
}

/**
 * 모델을 연다. files는 { name, size, readSync(start, end) } 목록이다.
 * 돌려주는 값의 view는 화면에 보낼 요약, tensors는 값 보기에 쓰는 원본이다.
 */
export async function openModel(list, { load = (name) => import(`./netron/${name}.js`), onRead, outer } = {}) {
  if (!list.length) throw new ModelError('파일이 없습니다.');
  const files = new Map(list.map((file) => [file.name, file]));
  const main = lead(files);
  if (!main.size) throw new ModelError(`‘${main.name}’은 빈 파일입니다.`);
  const base = await load('base');
  const streams = new Map();
  const session = {
    files, base, load, format: null, failed: null, warnings: [],
    warn(error) { if (this.warnings.length < 20) this.warnings.push(String(error?.message ?? error)); },
    stream(file) {
      if (file.open) return file.open();
      if (!streams.has(file)) streams.set(file, new Pages(file, onRead));
      return new FileStream(streams.get(file));
    },
  };
  const stream = session.stream(main);
  const candidates = guess(main.name, stream);
  if (candidates.includes('keras') && starts(stream.peek(Math.min(4, stream.length)), ZIP)) {
    const inner = await unpack(session, main, stream);
    if (inner) return openModel(inner.files, { load, onRead, outer: { ...main, name: outer?.name ?? main.name } });
  }
  const notes = [];
  for (const format of candidates) {
    let model;
    let context;
    try {
      session.format = await load(format);
      const factory = new session.format.ModelFactory();
      context = new Context(session, main.name, session.stream(main));
      if (format === 'safetensors' || format === 'gguf') checkLength(format, context.stream);
      if (!(await factory.match(context))) continue;
      const shards = [...files.values()].filter((file) => file !== main && SHARD.test(file.name) && SHARD.exec(file.name)[1] === SHARD.exec(main.name)?.[1]);
      if (shards.length && (format === 'safetensors' || format === 'gguf') && context.type !== 'safetensors.json') await join(session, format, factory, context, shards);
      model = await factory.open(context);
    } catch (error) {
      throw explain(error, format);
    }
    const [, , part, whole] = SHARD.exec(main.name) ?? [];
    const chosen = [...files.keys()].filter((name) => SHARD.test(name)).length;
    if (whole && Number(whole) > chosen) notes.push(`${Number(whole)}개로 나뉜 파일 가운데 ${chosen === 1 ? `${Number(part)}번째 것만` : `${chosen}개만`} 열었습니다. 나뉜 파일을 모두 함께 고르면 모델 전체를 봅니다.`);
    const size = outer?.size ?? [...streams.keys()].reduce((sum, file) => sum + file.size, 0);
    try {
      return describe(model, { name: outer?.name ?? main.name, size, format, files: outer ? 1 : streams.size, notes, unknown: session.warnings.length });
    } catch (error) {
      throw explain(error, format);
    }
  }
  if (session.failed) throw explain(session.failed, candidates[0]);
  const lower = main.name.toLowerCase();
  if (starts(stream.peek(Math.min(8, stream.length)), ZIP)) throw new ModelError('압축 파일 안에서 모델을 찾지 못했습니다. 압축을 풀고 안에 든 모델 파일을 골라 주세요.');
  if (candidates.length === 1 && lower.endsWith(`.${candidates[0]}`)) throw new ModelError(`이름은 ${FORMATS[candidates[0]].name}인데 내용이 그 형식이 아닙니다. 파일이 깨졌거나 이름이 바뀌었는지 확인해 주세요.`);
  throw new ModelError(`여는 형식이 아닙니다. 여기서 여는 것은 ${KINDS}입니다.`);
}

/** Keras의 .keras와, 모델 파일을 담은 압축 파일을 푼 목록. 압축 안에 모델 파일이 없으면(PyTorch 파일도 압축이다) null */
async function unpack(session, main, stream) {
  let entries;
  try {
    entries = (await session.load('zip')).Archive.open(stream, 'zip')?.entries;
  } catch (error) {
    throw explain(error, main.name.toLowerCase().endsWith('.keras') ? 'keras' : 'pytorch');
  } finally {
    stream.seek(0);
  }
  if (!entries) return null;
  const names = [...entries.keys()];
  const inside = names.some((name) => /(^|\/)data\.pkl$|(^|\/)\.data\/version$/.test(name)) ? [] : names.filter((name) => /(^|\/)(config\.json|metadata\.json|model\.weights\.(h5|npz))$|\.(onnx|onnx_data|tflite|gguf|safetensors|safetensors\.index\.json|pt|pth|h5|keras)$/i.test(name));
  if (!inside.length) return null;
  const keras = inside.find((name) => /(^|\/)config\.json$/.test(name));
  const chosen = keras ? inside.filter((name) => name.slice(0, name.lastIndexOf('/') + 1) === keras.slice(0, -'config.json'.length)) : inside;
  return { files: chosen.map((name) => ({ name: name.split('/').pop(), size: entries.get(name).length, open() { const part = entries.get(name); part.seek(0); return part; } })) };
}

/** 앞에 적힌 크기가 파일 길이를 넘으면 어느 층부터 잘렸는지 알려 준다. */
function checkLength(format, stream) {
  if (format !== 'safetensors' || stream.length < 9) return;
  const view = new DataView(stream.peek(8).slice().buffer);
  const size = Number(view.getBigUint64(0, true));
  if (stream.peek(9)[8] !== 0x7b) return;
  if (size + 8 > stream.length) throw new ModelError(`safetensors 파일의 앞부분(${number(size)}바이트)이 다 들어 있지 않습니다. 내려받기가 끝까지 됐는지 확인해 주세요.`);
  stream.seek(8);
  const text = new TextDecoder().decode(stream.read(size));
  stream.seek(0);
  let header;
  try { header = JSON.parse(text); } catch { throw new ModelError('safetensors 파일의 앞부분에 적힌 층 목록을 읽지 못했습니다. 파일이 깨졌습니다.'); }
  const body = stream.length - 8 - size;
  let needed = 0;
  let cut = null;
  for (const [name, entry] of Object.entries(header)) {
    if (name === '__metadata__' || !entry?.data_offsets) continue;
    const end = entry.data_offsets[1];
    needed = Math.max(needed, end);
    if (end > body && (!cut || end < cut.end)) cut = { name, end };
  }
  if (cut) throw new ModelError(`파일이 중간에서 끝납니다. ‘${cut.name}’부터 값이 모자랍니다(있어야 할 크기 ${number(needed + size + 8)}바이트, 파일 ${number(stream.length)}바이트).`);
}

/** 차례 파일 없이 고른 나뉜 파일을 하나로 합친다. */
async function join(session, format, factory, context, shards) {
  const target = context.value;
  await target.read();
  target.read = async () => {};
  const table = format === 'gguf' ? 'tensors' : 'entries';
  for (const file of shards.sort((first, second) => first.name.localeCompare(second.name))) {
    const part = new Context(session, file.name, session.stream(file));
    checkLength(format, part.stream);
    if (!(await factory.match(part))) throw new ModelError(`‘${file.name}’은 다른 조각과 형식이 다릅니다.`);
    await part.value.read();
    for (const [name, tensor] of part.value[table]) target[table].set(name, tensor);
  }
}

// -------------------------------------------------------------- 화면이 쓰는 모양으로

const BITS = {
  float64: 64, float32: 32, tf32: 32, float16: 16, bfloat16: 16, int64: 64, uint64: 64, int32: 32, uint32: 32, int16: 16, uint16: 16, int8: 8, uint8: 8, boolean: 8, xint8: 8,
  qint8: 8, quint8: 8, qint16: 16, quint16: 16, qint32: 32, quint32: 32, quint4x2: 4, quint2x4: 2, 'complex<float32>': 64, 'complex<float64>': 128,
  float4e2m1: 4, float4e2m1fn: 4, float6e2m3: 6, float6e3m2: 6,
};
const bitsOf = (type) => BITS[type] ?? (/^float8/.test(type) ? 8 : Number(/^u?int(\d+)$/.exec(type)?.[1] ?? 0));
/** GGUF의 묶음 양자화: [한 묶음의 값 수, 바이트] */
const BLOCKS = {
  q4_0: [32, 18], q4_1: [32, 20], q5_0: [32, 22], q5_1: [32, 24], q8_0: [32, 34], q8_1: [32, 40], q2_k: [256, 84], q3_k: [256, 110], q4_k: [256, 144], q5_k: [256, 176], q6_k: [256, 210], q8_k: [256, 292],
  iq2_xxs: [256, 66], iq2_xs: [256, 74], iq3_xxs: [256, 98], iq1_s: [256, 50], iq4_nl: [32, 18], iq3_s: [256, 110], iq2_s: [256, 82], iq4_xs: [256, 136], iq1_m: [256, 56],
  tq1_0: [256, 54], tq2_0: [256, 66], mxfp4: [32, 17], nvfp4: [64, 36], q1_0: [128, 18],
};

const plain = (value) => (typeof value === 'bigint' ? Number(value) : value);
const dimensions = (shape) => Array.from(shape?.dimensions ?? [], (value) => (value === null || value === undefined || value === '' ? '?' : plain(value)));

function typeOf(type) {
  if (!type) return null;
  if (type.shape !== undefined || type.dataType) return { type: String(type.dataType ?? '?'), shape: type.shape?.dimensions || type.shape === undefined ? dimensions(type.shape) : [] };
  return { type: String(type), shape: null };
}

/**
 * 정수로 적힌 모양과 자리 번호, 계산 그림 속에 하나만 적힌 수(나누는 수, 더하는 수)는 학습한 값이 아니므로 따로 센다.
 * 양자화된 정수는 가중치다.
 */
function learned(type, quantized, rank, drawn) {
  if (drawn && rank === 0) return false;
  if (quantized || BLOCKS[type] || /^(float|bfloat|tf32|complex|q|xint8|mx)/.test(type)) return true;
  return /^u?int(2|3|4|8)$/.test(type) && rank > 1;
}

/** ONNX의 정수 모델은 값의 뜻을 입력 이름으로만 알 수 있다. 눈금과 영점은 빼고, 32비트 정수로 적은 편향은 넣는다. */
const RULER = /_(scale|zero_point)s?$|^(scales|zero_points)$/;
const isBias = (role, type, rank) => type === 'int32' && rank > 0 && /^(B|bias)$/.test(role);

const LIMIT = 160;
function valueText(value, type) {
  if (value === null || value === undefined) return '없음';
  if (type === 'graph') return value.name || '안쪽 그림';
  if (typeof value === 'bigint' || typeof value === 'number' || typeof value === 'boolean') return typeof value === 'number' && !Number.isInteger(value) ? String(Number(value.toPrecision(7))) : String(value);
  if (typeof value === 'string') return value.length > LIMIT ? `${value.slice(0, LIMIT)}…` : value;
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    const items = Array.from(value.slice(0, 24), (item) => valueText(item));
    return `[${items.join(', ')}${value.length > 24 ? `, … ${number(value.length)}개` : ''}]`;
  }
  if (value.type?.dataType || value.type?.name) return value.name || value.type.name || String(value.type);
  if (value instanceof Map) return `${number(value.size)}개 묶음`;
  if (value.constructor === Object) {
    const entries = Object.entries(value).slice(0, 8).map(([key, item]) => `${key}: ${item && typeof item === 'object' ? '…' : valueText(item)}`);
    return `{ ${entries.join(', ')} }`;
  }
  const text = String(value);
  return text.startsWith('[object') ? value.constructor?.name ?? '값' : text.slice(0, LIMIT);
}

/** TFLite는 이름이 겹치지 않게 줄을 바꿔 번호를 붙인다. 화면에는 이름만 쓴다. */
const clean = (name) => String(name ?? '').split('\n')[0];
const last = (name) => String(name ?? '').split('.').pop();
const holds = (argument) => Array.isArray(argument.value) && argument.value.some((value) => value?.initializer);

/**
 * PyTorch 파일의 층 펴기. 모듈째 저장한 파일은 속 모듈을 이름 길(encoder.0.linear)로 펴고,
 * 이름과 값만 한데 든 사전은 이름 앞부분이 같은 것끼리 층으로 나눈다.
 */
function spread(node, path = '') {
  const kind = String(node.type?.name ?? '');
  const inputs = node.inputs ?? [];
  const holder = inputs.find(({ name, type }) => name === '_modules' && /^object/.test(type));
  if (holder) {
    const children = holder.type === 'object[]' ? holder.value.map((child) => [last(child.name), child]) : (holder.value?.inputs ?? []).filter(({ type }) => type === 'object').map(({ name, value }) => [name, value]);
    const own = inputs.filter((argument) => argument !== holder && !argument.name.startsWith('_'));
    const here = children.length && !own.some(holds) ? [] : [{ name: path || last(kind), type: node.type, inputs: own, outputs: [], attributes: [] }];
    return [...here, ...children.flatMap(([name, child]) => spread(child, path ? `${path}.${name}` : name))];
  }
  if (/(^|\.)(dict|OrderedDict)$/.test(kind) && inputs.filter((argument) => holds(argument) && argument.name.includes('.')).length > 1) {
    const groups = new Map();
    for (const argument of inputs) {
      const at = holds(argument) ? argument.name.lastIndexOf('.') : -1;
      const name = at < 0 ? '' : argument.name.slice(0, at);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push({ name: argument.name.slice(at + 1), value: argument.value, type: argument.type, visible: argument.visible });
    }
    return [...groups].map(([name, list]) => ({ name: name || '그 밖의 값', type: { name: 'Weights' }, inputs: list, outputs: [], attributes: [] }));
  }
  return [node];
}

/** 이름이 없거나 번호뿐인 층에 붙일 이름 */
function nameOf(node, format) {
  const name = clean(node.name || node.identifier);
  if (format === 'tflite') return clean((node.chain?.length ? node.chain[node.chain.length - 1].outputs : node.outputs)?.[0]?.value?.[0]?.name ?? node.outputs?.[0]?.value?.[0]?.name) || name;
  if (format !== 'gguf') return name;
  const weights = (node.inputs ?? []).filter(holds).map((argument) => argument.value[0].name.replace(/\.(weight|bias)$/, ''));
  if (new Set(weights).size === 1) return weights[0];
  const block = /^(.*\.)?\d+\./.exec(weights[0] ?? '')?.[0] ?? '';
  return name ? `${block}${name}` : '';
}

/** 형식마다 다른 모델을 { view, tensors } 한 모양으로 바꾼다. */
function describe(model, file) {
  const tensors = [];
  const layers = [];
  const graphs = [];
  const seen = new Map();
  const shared = new Map();

  function addTensor(tensor, label, quantization = tensor.quantization, role = '') {
    if (seen.has(tensor)) { tensors[seen.get(tensor)].uses += 1; return seen.get(tensor); }
    const { type, shape } = typeOf(tensor.type) ?? { type: '?', shape: [] };
    const kind = BLOCKS[quantization?.type] ? quantization.type : type;
    // 이름은 둘이지만 값은 하나인 가중치(묶인 임베딩)를 두 번 세지 않는다.
    const store = tensor._data && typeof tensor._data === 'object' && tensor._offset !== undefined ? tensor._data : tensor._data instanceof FileStream ? tensor._data : null;
    if (store) {
      const key = `${tensor._offset ?? 0}:${shape}:${kind}`;
      const twins = shared.get(store) ?? new Map();
      shared.set(store, twins);
      if (twins.has(key)) { const twin = twins.get(key); tensors[twin].uses += 1; (tensors[twin].names ??= []).push(clean(tensor.name || label)); seen.set(tensor, twin); return twin; }
      twins.set(key, tensors.length);
    }
    const count = shape.every((value) => typeof value === 'number') ? shape.reduce((product, value) => product * value, 1) : 0;
    const block = BLOCKS[kind];
    const bytes = block ? Math.ceil(count / block[0]) * block[1] : Math.ceil((count * bitsOf(kind)) / 8);
    const counted = file.format === 'onnx' && RULER.test(role) ? false : learned(kind, !!quantization?.type || !!block, shape.length, file.format === 'onnx' || file.format === 'tflite') || (file.format === 'onnx' && isBias(role, kind, shape.length));
    const info = { name: clean(tensor.name || label), type: kind, shape, count, bytes, uses: 1, learned: counted };
    if (quantization && !block) info.quantized = quantText(quantization);
    seen.set(tensor, tensors.length);
    tensors.push(Object.assign(info, { source: tensor }));
    return tensors.length - 1;
  }

  function values(argument, owner = '') {
    if (!Array.isArray(argument.value)) return [];
    return argument.value.filter((value) => value && typeof value === 'object').map((value) => {
      const known = typeOf(value.type);
      const entry = { name: clean(value.name), type: known?.type ?? '', shape: known?.shape ?? null };
      if (value.initializer) entry.tensor = addTensor(value.initializer, value.name || (owner ? `${owner}.${argument.name}` : argument.name), value.quantization ?? value.initializer.quantization, argument.name);
      return entry;
    });
  }

  const isGraph = (value) => value && Array.isArray(value.nodes);

  function addGraph(graph, name, parent) {
    const known = graphs.find(({ source }) => source === graph);
    if (known) return known.id;
    const id = graphs.length;
    const entry = { id, name: name || graph.name || '', parent, source: graph, nodes: [], edges: [], inputs: [], outputs: [] };
    graphs.push(entry);
    const from = new Map();
    const uses = [];
    const port = (argument, side) => {
      (side === 'in' ? entry.inputs : entry.outputs).push({ name: clean(argument.name), side, values: values(argument) });
      return Array.isArray(argument.value) ? argument.value.filter((value) => value?.name) : [];
    };
    const signature = graph.signatures?.[0] ?? graph;
    for (const [index, argument] of (signature.inputs ?? []).entries()) if (argument.visible !== false) for (const value of port(argument, 'in')) from.set(value.name, { port: 'in', index });
    for (const node of file.format === 'pytorch' ? graph.nodes.flatMap((part) => spread(part)) : graph.nodes) {
      const layer = addLayer(node, id);
      entry.nodes.push(layer.id);
      const tail = node.chain?.length ? node.chain[node.chain.length - 1] : null;
      for (const argument of (tail?.outputs?.length ? tail.outputs : node.outputs) ?? []) for (const value of argument.value ?? []) if (value?.name) from.set(value.name, { node: layer.id });
      for (const argument of [...(node.inputs ?? []), ...(node.chain ?? []).flatMap((part) => part.inputs ?? [])]) {
        if (!Array.isArray(argument.value) || (argument.type && !argument.type.endsWith('*') && !argument.value.some((value) => value?.name && value.type !== undefined))) continue;
        for (const value of argument.value) if (value && typeof value === 'object' && value.name && !value.initializer) uses.push({ to: { node: layer.id }, value });
      }
      for (const value of node.controlDependencies ?? []) if (value?.name) uses.push({ to: { node: layer.id }, value, control: true });
    }
    for (const [index, argument] of (signature.outputs ?? []).entries()) if (argument.visible !== false) for (const value of port(argument, 'out')) uses.push({ to: { port: 'out', index }, value });
    const drawn = new Set();
    for (const { to, value, control } of uses) {
      const start = from.get(value.name);
      if (!start) continue;
      const known = typeOf(value.type);
      const key = `${start.node ?? `i${start.index}`}>${to.node ?? `o${to.index}`}>${value.name}`;
      if (drawn.has(key)) continue;
      drawn.add(key);
      entry.edges.push({ from: start, to, name: clean(value.name), type: known?.type ?? '', shape: known?.shape ?? null, ...(control ? { control } : {}) });
    }
    return id;
  }

  function addLayer(node, graph) {
    const layer = { id: layers.length, graph, name: nameOf(node, file.format), type: String(node.type?.name ?? '').split('.').pop() || '층', full: String(node.type?.name ?? ''), category: node.type?.category ?? '', inputs: [], outputs: [], attributes: [], graphs: [], chain: [] };
    layers.push(layer);
    const attribute = (argument) => {
      const inner = argument.type === 'graph' || isGraph(argument.value) ? [argument.value] : argument.type === 'graph[]' && Array.isArray(argument.value) ? argument.value : null;
      if (inner) {
        for (const [index, value] of inner.entries()) if (isGraph(value)) layer.graphs.push({ name: argument.name, id: addGraph(value, `${layer.name || layer.type} › ${argument.name}${inner.length > 1 ? ` ${index + 1}` : ''}`, graph) });
        return;
      }
      if (argument.type === 'tensor' && argument.value?.type) { layer.attributes.push({ name: argument.name, value: '', type: 'tensor', tensor: addTensor(argument.value, `${layer.name}.${argument.name}`) }); return; }
      if ((argument.type === 'object' || argument.type === 'object[]') && argument.value) {
        const parts = Array.isArray(argument.value) ? argument.value : [argument.value];
        if (parts.some((part) => part?.type?.name)) { layer.parts = [...(layer.parts ?? []), ...parts.filter((part) => part?.type?.name).map((part) => addLayer(part, graph).id)]; return; }
      }
      layer.attributes.push({ name: argument.name, value: valueText(argument.value, argument.type), ...(argument.visible === false ? { usual: true } : {}) });
    };
    for (const argument of node.inputs ?? []) {
      if (!Array.isArray(argument.value) || (argument.type && !argument.type.endsWith('*') && !argument.value.some((value) => value?.initializer || value?.name))) {
        if (argument.value !== undefined && argument.value !== null) attribute(argument);
        continue;
      }
      layer.inputs.push({ name: argument.name, values: values(argument, layer.name) });
    }
    for (const argument of node.outputs ?? []) layer.outputs.push({ name: argument.name, values: values(argument, layer.name) });
    for (const argument of node.attributes ?? []) attribute(argument);
    for (const argument of node.blocks ?? []) attribute(argument);
    for (const part of [...(node.chain ?? []), ...(node.inner ? [node.inner] : [])]) {
      layer.chain.push(String(part.type?.name ?? ''));
      for (const argument of part.inputs ?? []) if (Array.isArray(argument.value) && argument.value.some((value) => value?.initializer)) layer.inputs.push({ name: argument.name, values: values(argument, layer.name) });
    }
    if (isGraph(node.type)) layer.graphs.push({ name: '속 구조', id: addGraph(node.type, `${layer.name || layer.type} 속`, graph) });
    return layer;
  }

  for (const [index, graph] of (model.modules ?? []).entries()) if (isGraph(graph)) addGraph(graph, graph.name || (model.modules.length > 1 ? `그림 ${index + 1}` : ''), null);
  if (!graphs.length || !layers.length) throw new ModelError('파일은 열었지만 층이 하나도 들어 있지 않습니다.');

  // 층마다 가진 값과, 모델 전체의 합
  const owned = new Set();
  for (const layer of layers) {
    const own = new Set([...layer.inputs, ...layer.outputs].flatMap((argument) => argument.values.map(({ tensor }) => tensor)).concat(layer.attributes.map(({ tensor }) => tensor)).filter((index) => index !== undefined));
    layer.tensors = [...own];
    layer.params = 0;
    layer.bytes = 0;
    for (const index of own) {
      const tensor = tensors[index];
      layer.bytes += tensor.bytes;
      if (tensor.learned) layer.params += tensor.count;
      owned.add(index);
    }
  }
  const total = { layers: layers.length, weighted: 0, params: 0, constants: 0, tensors: tensors.length, bytes: 0, shared: 0 };
  const types = new Map();
  for (const tensor of tensors) {
    const slot = types.get(tensor.type) ?? { name: tensor.type, tensors: 0, count: 0, bytes: 0 };
    slot.tensors += 1;
    slot.count += tensor.count;
    slot.bytes += tensor.bytes;
    types.set(tensor.type, slot);
    total.bytes += tensor.bytes;
    if (tensor.learned) total.params += tensor.count;
    else total.constants += tensor.count;
    if (tensor.uses > 1 && tensor.learned) total.shared += 1;
  }
  const inner = new Set(layers.flatMap(({ parts }) => parts ?? []));
  total.layers -= inner.size;
  for (const layer of layers) if (layer.params && !inner.has(layer.id)) total.weighted += 1;
  for (const graph of graphs) { graph.flow = graph.edges.some(({ from, to }) => from.node !== undefined && to.node !== undefined); delete graph.source; }
  return {
    tensors: tensors.map(({ source }) => source),
    view: {
      file: { name: file.name, size: file.size, kind: file.format, files: file.files, format: String(model.format ?? FORMATS[file.format].name), producer: String(model.producer ?? ''), notes: file.notes, unknown: file.unknown,
        about: [...(model.metadata ?? []), ...(model.modules ?? []).flatMap((graph) => graph.metadata ?? [])].slice(0, 60).map((argument) => ({ name: argument.name, value: valueText(argument.value) })), imports: (model.imports ?? []).map?.(String) ?? [] },
      total,
      types: [...types.values()].sort((first, second) => second.bytes - first.bytes),
      graphs,
      layers,
      tensors: tensors.map(({ source, ...info }) => info),
    },
  };
}

function quantText(quantization) {
  const { scale, offset, bias, dimension } = quantization;
  const list = Array.isArray(scale) || ArrayBuffer.isView(scale) ? Array.from(scale) : scale !== undefined ? [scale] : [];
  if (!list.length) return '양자화된 값';
  const shift = Array.isArray(offset) || ArrayBuffer.isView(offset) ? Array.from(offset, Number) : offset !== undefined ? [Number(offset)] : [];
  if (list.length > 1) return `${number(list.length)}개 줄마다 배율이 다른 양자화${dimension !== undefined ? ` (${Number(dimension) + 1}번째 축)` : ''}`;
  return `저장한 정수${shift[0] ? ` − ${shift[0]}` : ''}에 ${Number(Number(list[0]).toPrecision(5))}을 곱하면 원래 값${bias?.length ? `, 여기에 ${bias[0]}을 더함` : ''}`;
}

// -------------------------------------------------------------- 이름 묶음

/**
 * 연결이 없는 파일(safetensors, 가중치만 든 PyTorch와 Keras)은 이름의 점(.)이나 빗금(/)으로 묶음을 만든다.
 * 번호만 다르고 속이 똑같은 묶음은 하나로 접고 몇 개인지 적는다.
 */
export function nameTree(view, graph) {
  const root = { name: '', path: '', children: new Map(), layer: null };
  for (const id of view.graphs[graph].nodes) {
    const layer = view.layers[id];
    const parts = layer.name ? layer.name.split(layer.name.includes('/') ? '/' : '.') : [`층 ${id + 1}`];
    let at = root;
    for (const part of parts) {
      if (!at.children.has(part)) at.children.set(part, { name: part, path: at.path ? `${at.path}.${part}` : part, children: new Map(), layer: null });
      at = at.children.get(part);
    }
    at.layer = id;
  }
  const sign = (node) => {
    if (node.sign === undefined) {
      const layer = node.layer === null ? null : view.layers[node.layer];
      const own = layer ? `${layer.type}|${layer.inputs.map(({ name, values }) => `${name}:${values.map(({ tensor }) => (tensor === undefined ? '' : `${view.tensors[tensor].type}${view.tensors[tensor].shape}`))}`).join('|')}` : '';
      node.sign = `${own}{${[...node.children].map(([name, child]) => `${name}=${sign(child)}`).join(',')}}`;
    }
    return node.sign;
  };
  const gather = (node, into) => {
    if (node.layer !== null) for (const index of view.layers[node.layer].tensors) into.add(index);
    for (const child of node.children.values()) gather(child, into);
    return into;
  };
  const nodes = [];
  const edges = [];
  // group: 이 자리에서 접힌 형제들, all: 위에서 접힌 묶음까지 합친 실제 자리들
  const add = (parent, group, all) => {
    let node = group[0];
    let name = group.length > 1 ? `${group[0].name} … ${group[group.length - 1].name}` : node.name;
    // 갈래가 하나뿐인 묶음은 이름을 이어 한 상자로 만든다.
    while (node.layer === null && node.children.size === 1) {
      const [key] = node.children.keys();
      if (/^\d+$/.test(key)) break;
      node = node.children.get(key);
      all = all.map((twin) => twin.children.get(key));
      name = name ? `${name}.${key}` : key;
    }
    const held = new Set();
    for (const twin of all) gather(twin, held);
    const id = nodes.length;
    nodes.push({ id, name, path: node.path, layer: node.layer, twins: node.layer === null ? [] : all.map(({ layer }) => layer), repeat: group.length, params: [...held].reduce((sum, index) => sum + (view.tensors[index].learned ? view.tensors[index].count : 0), 0) });
    if (parent !== null) edges.push({ from: parent, to: id });
    const groups = [];
    for (const child of node.children.values()) {
      const before = groups[groups.length - 1];
      if (before && /^\d+$/.test(child.name) && /^\d+$/.test(before[0].name) && sign(before[0]) === sign(child)) before.push(child);
      else groups.push([child]);
    }
    for (const part of groups) add(id, part, all.flatMap((twin) => part.map((child) => twin.children.get(child.name))));
  };
  if (root.children.size > 1) root.name = view.file.name;
  add(null, [root], [root]);
  return { nodes, edges };
}

// -------------------------------------------------------------- 값 보기

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
let halves = null;
function half(bits) {
  if (!halves) {
    halves = new Float32Array(65536);
    for (let index = 0; index < 65536; index += 1) {
      const sign = index & 0x8000 ? -1 : 1;
      const exponent = (index >> 10) & 31;
      const fraction = index & 1023;
      halves[index] = exponent === 0 ? sign * fraction * 2 ** -24 : exponent === 31 ? (fraction ? NaN : sign * Infinity) : sign * (1 + fraction / 1024) * 2 ** (exponent - 15);
    }
  }
  return halves[bits];
}

const word = (bytes, at) => bytes[at] | (bytes[at + 1] << 8);

/** ggml의 묶음 양자화를 실수로 되돌린다(ggml-quants.c와 같은 셈, gguf-py로 견줌). */
const UNPACK = {
  q4_0(b, at, out, to) { const d = half(word(b, at)); for (let i = 0; i < 16; i += 1) { const v = b[at + 2 + i]; out[to + i] = ((v & 15) - 8) * d; out[to + 16 + i] = ((v >> 4) - 8) * d; } },
  q4_1(b, at, out, to) { const d = half(word(b, at)); const m = half(word(b, at + 2)); for (let i = 0; i < 16; i += 1) { const v = b[at + 4 + i]; out[to + i] = (v & 15) * d + m; out[to + 16 + i] = (v >> 4) * d + m; } },
  q5_0(b, at, out, to) { const d = half(word(b, at)); const h = (b[at + 2] | (b[at + 3] << 8) | (b[at + 4] << 16) | (b[at + 5] << 24)) >>> 0; for (let i = 0; i < 16; i += 1) { const v = b[at + 6 + i]; out[to + i] = (((v & 15) | (((h >>> i) & 1) << 4)) - 16) * d; out[to + 16 + i] = (((v >> 4) | (((h >>> (i + 16)) & 1) << 4)) - 16) * d; } },
  q5_1(b, at, out, to) { const d = half(word(b, at)); const m = half(word(b, at + 2)); const h = (b[at + 4] | (b[at + 5] << 8) | (b[at + 6] << 16) | (b[at + 7] << 24)) >>> 0; for (let i = 0; i < 16; i += 1) { const v = b[at + 8 + i]; out[to + i] = ((v & 15) | (((h >>> i) & 1) << 4)) * d + m; out[to + 16 + i] = ((v >> 4) | (((h >>> (i + 16)) & 1) << 4)) * d + m; } },
  q8_0(b, at, out, to) { const d = half(word(b, at)); for (let i = 0; i < 32; i += 1) out[to + i] = ((b[at + 2 + i] << 24) >> 24) * d; },
  q2_k(b, at, out, to) {
    const d = half(word(b, at + 80)); const m = half(word(b, at + 82));
    for (let j = 0; j < 16; j += 1) {
      const scale = b[at + j]; const block = Math.floor(j / 8); const inner = j % 8; const shift = Math.floor(inner / 2) * 2; const half16 = (inner % 2) * 16;
      for (let l = 0; l < 16; l += 1) out[to + j * 16 + l] = d * (scale & 15) * ((b[at + 16 + block * 32 + half16 + l] >> shift) & 3) - m * (scale >> 4);
    }
  },
  q3_k(b, at, out, to) {
    const d = half(word(b, at + 108));
    for (let j = 0; j < 16; j += 1) {
      let s = j < 8 ? b[at + 96 + j] & 15 : b[at + 96 + j - 8] >> 4;
      s |= ((b[at + 104 + (j % 4)] >> (2 * Math.floor(j / 4))) & 3) << 4;
      const scale = d * (s - 32); const block = Math.floor(j / 8); const inner = j % 8; const shift = Math.floor(inner / 2) * 2; const half16 = (inner % 2) * 16; const bit = Math.floor(j / 2);
      for (let l = 0; l < 16; l += 1) { const high = (b[at + half16 + l] >> bit) & 1; out[to + j * 16 + l] = scale * (((b[at + 32 + block * 32 + half16 + l] >> shift) & 3) - (high ? 0 : 4)); }
    }
  },
  q4_k(b, at, out, to) { grouped(b, at, out, to, 16, (j, l) => { const v = b[at + 16 + Math.floor(j / 2) * 32 + l]; return j % 2 ? v >> 4 : v & 15; }); },
  q5_k(b, at, out, to) { grouped(b, at, out, to, 48, (j, l) => { const v = b[at + 48 + Math.floor(j / 2) * 32 + l]; return (j % 2 ? v >> 4 : v & 15) | (((b[at + 16 + l] >> j) & 1) << 4); }); },
  q6_k(b, at, out, to) {
    const d = half(word(b, at + 208));
    for (let n = 0; n < 2; n += 1) for (let l = 0; l < 32; l += 1) {
      const low = at + n * 64 + l; const high = b[at + 128 + n * 32 + l]; const s = Math.floor(l / 16);
      const put = (part, value) => { out[to + n * 128 + part * 32 + l] = d * ((b[at + 192 + n * 8 + s + part * 2] << 24) >> 24) * (value - 32); };
      put(0, (b[low] & 15) | ((high & 3) << 4)); put(1, (b[low + 32] & 15) | (((high >> 2) & 3) << 4)); put(2, (b[low] >> 4) | (((high >> 4) & 3) << 4)); put(3, (b[low + 32] >> 4) | ((high >> 6) << 4));
    }
  },
};
/** q4_K와 q5_K: 32개마다 6비트 배율과 바닥값 */
function grouped(b, at, out, to, _, code) {
  const d = half(word(b, at)); const m = half(word(b, at + 2)); const s = at + 4;
  for (let j = 0; j < 8; j += 1) {
    const scale = j < 4 ? b[s + j] & 63 : (b[s + 8 + j - 4] & 15) | ((b[s + j - 4] >> 6) << 4);
    const floor = j < 4 ? b[s + 4 + j] & 63 : (b[s + 8 + j - 4] >> 4) | ((b[s + 4 + j - 4] >> 6) << 4);
    for (let l = 0; l < 32; l += 1) out[to + j * 32 + l] = d * scale * code(j, l) - m * floor;
  }
}

const view64 = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
/** 바이트를 실수 배열로. 모르는 자료형이면 null */
export function decodeBytes(type, bytes, little = true) {
  const block = BLOCKS[type];
  if (block) {
    const unpack = UNPACK[type];
    if (!unpack) return null;
    const total = Math.floor(bytes.length / block[1]);
    const out = new Float32Array(total * block[0]);
    for (let index = 0; index < total; index += 1) unpack(bytes, index * block[1], out, index * block[0]);
    return out;
  }
  const size = bitsOf(type) / 8;
  if (type === 'int4' || type === 'uint4') return Float64Array.from({ length: bytes.length * 2 }, (_, index) => { const value = index % 2 ? bytes[index >> 1] >> 4 : bytes[index >> 1] & 15; return type === 'int4' && value > 7 ? value - 16 : value; });
  if (!Number.isInteger(size) || size < 1 || /^(float8|complex|tf32)/.test(type)) return null;
  const count = Math.floor(bytes.length / size);
  const data = view64(bytes);
  const read = {
    float32: (at) => data.getFloat32(at, little), float64: (at) => data.getFloat64(at, little), float16: (at) => half(data.getUint16(at, little)),
    bfloat16: (at) => { u32[0] = data.getUint16(at, little) << 16; return f32[0]; },
    int8: (at) => data.getInt8(at), uint8: (at) => data.getUint8(at), boolean: (at) => (data.getUint8(at) ? 1 : 0), int16: (at) => data.getInt16(at, little), uint16: (at) => data.getUint16(at, little),
    int32: (at) => data.getInt32(at, little), uint32: (at) => data.getUint32(at, little), int64: (at) => Number(data.getBigInt64(at, little)), uint64: (at) => Number(data.getBigUint64(at, little)),
  }[type.replace(/^q(?=u?int)/, '').replace(/^x(?=int)/, '')];
  if (!read) return null;
  const out = new Float64Array(count);
  for (let index = 0; index < count; index += 1) out[index] = read(index * size);
  return out;
}

const CHUNK = 1 << 20;
const sampleSide = 48;

/** 텐서의 값을 조각으로 읽는 함수 묶음. 읽지 못하면 까닭을 담아 던진다. */
function source(tensor, info, base) {
  const { shape, type, count } = info;
  const natural = [];
  for (let index = shape.length - 1, step = 1; index >= 0; index -= 1) { natural[index] = step; step *= shape[index]; }
  const stride = Array.isArray(tensor.stride) && tensor.stride.length ? tensor.stride.map(Number) : natural;
  const straight = stride.every((value, index) => value === natural[index] || shape[index] === 1);
  const little = tensor.encoding !== '>';
  const layout = tensor.type?.layout;
  if (layout && layout !== 'strided') throw new ModelError('빈 곳이 많은 성긴 배열이라 값을 펼쳐 보이지 않습니다. 모양만 보입니다.');
  if (tensor.encoding === '|') {
    const values = tensor.values;
    if (!values || typeof values.length !== 'number') throw new ModelError('이 파일에는 모양만 있고 값은 들어 있지 않습니다.');
    if (typeof values[0] === 'string' || values[0] instanceof Uint8Array) throw new ModelError('숫자가 아니라 글자를 담은 값입니다.');
    return { read: (start, end) => Float64Array.from({ length: end - start }, (_, index) => Number(values[start + index])) };
  }
  const block = BLOCKS[type];
  if (block && !UNPACK[type]) throw new ModelError(`${type.toUpperCase()} 방식으로 줄인 값은 되돌려 보이지 못합니다. 모양과 용량만 보입니다.`);
  const held = [tensor.raw, tensor.data, tensor._data].find((part) => part && typeof part.peek === 'function' && typeof part.length === 'number');
  const bits = bitsOf(type);
  if (held && straight && (block || (bits >= 8 && bits % 8 === 0))) {
    const skip = tensor._offset ?? 0;
    const need = info.bytes;
    if (held.length - skip < need) throw new ModelError(`값이 모자랍니다. ${number(need)}바이트가 있어야 하는데 ${number(Math.max(0, held.length - skip))}바이트만 들어 있습니다.`);
    const unit = block ? block[1] : bits / 8;
    const per = block ? block[0] : 1;
    return {
      read(start, end) {
        const first = Math.floor(start / per);
        const last = Math.ceil(end / per);
        const position = held.position;
        held.seek(skip + first * unit);
        const bytes = held.peek((last - first) * unit);
        held.seek(position);
        const out = decodeBytes(type, bytes, little);
        if (!out) throw new ModelError(`${type} 자료형의 값은 아직 읽지 못합니다. 모양과 용량만 보입니다.`);
        return out.subarray(start - first * per, end - first * per);
      },
    };
  }
  if (count > 1 << 24) throw new ModelError('값이 너무 많아 펼쳐 보이지 않습니다. 모양과 용량만 보입니다.');
  const bytes = tensor.values;
  if (!bytes || !bytes.length) throw new ModelError('이 파일에는 모양만 있고 값은 들어 있지 않습니다.');
  if (straight && bytes instanceof Uint8Array) {
    const out = decodeBytes(type, bytes, little);
    if (out) {
      if (out.length < count) throw new ModelError(`값이 모자랍니다. ${number(count)}개가 있어야 하는데 ${number(out.length)}개만 들어 있습니다.`);
      return { read: (start, end) => out.subarray(start, end) };
    }
  }
  const all = new Float64Array(count);
  let at = 0;
  new base.Tensor(tensor).stream((value) => { all[at] = Number(value); at += 1; });
  return { read: (start, end) => all.subarray(start, end) };
}

/** 최솟값, 최댓값, 평균, 흩어진 정도, 0의 비율, 막대그래프와 앞쪽 표를 만든다. onStep(0~1)이 false를 돌려주면 그만두고 null을 준다. */
export async function inspectTensor(tensor, info, base, onStep = () => true) {
  const { shape, count } = info;
  const { read } = source(tensor, info, base);
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let squares = 0;
  let zeros = 0;
  let odd = 0;
  let mean = 0;
  let seen = 0;
  for (let start = 0; start < count; start += CHUNK) {
    const part = read(start, Math.min(count, start + CHUNK));
    for (let index = 0; index < part.length; index += 1) {
      const value = part[index];
      if (!Number.isFinite(value)) { odd += 1; continue; }
      if (value < min) min = value;
      if (value > max) max = value;
      if (value === 0) zeros += 1;
      seen += 1;
      sum += value;
      const away = value - mean;
      mean += away / seen;
      squares += away * (value - mean);
    }
    if (start + CHUNK < count && (await onStep((start + CHUNK) / count / 2)) === false) return null;
  }
  const bins = new Array(24).fill(0);
  if (seen && max > min) {
    const width = (max - min) / bins.length;
    for (let start = 0; start < count; start += CHUNK) {
      const part = read(start, Math.min(count, start + CHUNK));
      for (let index = 0; index < part.length; index += 1) { const value = part[index]; if (Number.isFinite(value)) bins[Math.min(bins.length - 1, Math.floor((value - min) / width))] += 1; }
      if (start + CHUNK < count && (await onStep(0.5 + (start + CHUNK) / count / 2)) === false) return null;
    }
  } else if (seen) bins[12] = seen;
  // 마지막 두 축을 표와 색 그림으로 보인다. 앞쪽 축은 첫 번째 것이다.
  const cols = shape.length ? shape[shape.length - 1] : 1;
  const rows = shape.length > 1 ? shape[shape.length - 2] : 1;
  const plane = { rows, cols, grid: { rows: Math.min(rows, sampleSide), cols: Math.min(cols, sampleSide), values: [] }, table: [] };
  if (count) {
    const stepRow = rows / plane.grid.rows;
    const stepCol = cols / plane.grid.cols;
    for (let row = 0; row < plane.grid.rows; row += 1) {
      const line = read(Math.floor(row * stepRow) * cols, Math.floor(row * stepRow) * cols + cols);
      for (let col = 0; col < plane.grid.cols; col += 1) plane.grid.values.push(line[Math.floor(col * stepCol)]);
    }
    for (let row = 0; row < Math.min(rows, 8); row += 1) plane.table.push(Array.from(read(row * cols, row * cols + Math.min(cols, 8))));
  }
  return { count, seen, min: seen ? min : NaN, max: seen ? max : NaN, mean: seen ? mean : NaN, deviation: seen ? Math.sqrt(squares / seen) : NaN, zeros, odd, bins, plane };
}

/** 텐서 하나를 NumPy(.npy) 파일로 만든다. 양자화된 값은 실수로 되돌린다. */
export function toNpy(tensor, info, base) {
  const { read } = source(tensor, info, base);
  const integer = /^u?int(8|16|32)$/.test(info.type);
  const kind = integer ? { int8: '|i1', uint8: '|u1', int16: '<i2', uint16: '<u2', int32: '<i4', uint32: '<u4' }[info.type] : info.type === 'float64' ? '<f8' : info.type === 'int64' ? '<i8' : '<f4';
  const Holder = { '|i1': Int8Array, '|u1': Uint8Array, '<i2': Int16Array, '<u2': Uint16Array, '<i4': Int32Array, '<u4': Uint32Array, '<f8': Float64Array, '<f4': Float32Array, '<i8': BigInt64Array }[kind];
  const body = new Holder(info.count);
  for (let start = 0; start < info.count; start += CHUNK) {
    const part = read(start, Math.min(info.count, start + CHUNK));
    if (kind === '<i8') for (let index = 0; index < part.length; index += 1) body[start + index] = BigInt(Math.round(part[index]));
    else body.set(part, start);
  }
  let head = `{'descr': '${kind}', 'fortran_order': False, 'shape': (${info.shape.join(', ')}${info.shape.length === 1 ? ',' : ''}), }`;
  head += ' '.repeat(63 - ((10 + head.length) % 64)) + '\n';
  const front = new Uint8Array(10 + head.length);
  front.set([0x93, 0x4e, 0x55, 0x4d, 0x50, 0x59, 1, 0, head.length & 255, head.length >> 8]);
  front.set(new TextEncoder().encode(head), 10);
  return new Blob([front, body]);
}
