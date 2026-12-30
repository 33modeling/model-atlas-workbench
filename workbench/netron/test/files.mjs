// 시험에서 쓰는 파일: 브라우저의 File 대신 바이트 배열이나 만들어 낸 큰 파일을 같은 모양으로 건넨다.
import { readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const example = (name) => join(here, '../../../web/network/examples', name);
export const fixture = (name) => join(here, name);
export const expected = JSON.parse(readFileSync(join(here, 'expected.json'), 'utf8'));

export const bytesFile = (name, bytes) => ({ name, size: bytes.length, readSync: (start, end) => new Uint8Array(bytes.subarray(start, end)) });
export const diskFile = (path) => bytesFile(basename(path), new Uint8Array(readFileSync(path)));

/** 이름 → { dtype, shape, bytes }를 safetensors 파일로 */
export function safetensors(name, table) {
  const header = {};
  let at = 0;
  for (const [key, { dtype, shape, bytes }] of Object.entries(table)) {
    header[key] = { dtype, shape, data_offsets: [at, at + bytes.length] };
    at += bytes.length;
  }
  const text = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(8 + text.length + at);
  new DataView(out.buffer).setBigUint64(0, BigInt(text.length), true);
  out.set(text, 8);
  for (const [index, { bytes }] of Object.values(table).entries()) out.set(bytes, 8 + text.length + Object.values(header)[index].data_offsets[0]);
  return bytesFile(name, out);
}
