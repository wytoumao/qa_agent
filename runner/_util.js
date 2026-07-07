// 通用工具：路径、面(surface)分类、registry 读写、参数解析、原子索引。
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve, join, relative, sep, basename } from 'node:path';
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const KNOWLEDGE = join(ROOT, 'knowledge');
export const INBOX = join(ROOT, 'inbox');
export const ARCHIVE = join(ROOT, 'archive');
export const ARTIFACTS = join(ROOT, 'artifacts');
export const REGISTRY = join(ROOT, 'registry.json');

// 顶层非「面」目录：这些不参与 needs 面集合，也不是失效/修复域。
const NON_FACE = new Set(['domain', 'flows', 'shared']);

// 一个绝对路径属于知识库的哪一类。
export function classifyPath(absPath) {
  const rel = relative(KNOWLEDGE, absPath);
  if (rel.startsWith('..')) return { kind: 'external' };
  const first = rel.split(sep)[0];
  if (first === 'shared') return { kind: 'shared' };
  if (first === 'domain') return { kind: 'domain' };
  if (first === 'flows') return { kind: 'flow' };
  if (first.startsWith('_') || first.startsWith('.')) return { kind: 'template' };
  // 其余顶层目录即为一个「面」（ops/web/api/app/toolchain/db/...）。
  if (existsSync(join(KNOWLEDGE, first))) return { kind: 'face', face: first };
  return { kind: 'unknown', first };
}

export function faceOf(absPath) {
  const c = classifyPath(absPath);
  return c.kind === 'face' ? c.face : null;
}

// 已建面清单：knowledge/ 下含 scripts/ 的顶层目录。
export function listFaces() {
  if (!existsSync(KNOWLEDGE)) return [];
  return readdirSync(KNOWLEDGE).filter((d) => {
    if (d.startsWith('_') || d.startsWith('.') || NON_FACE.has(d)) return false;
    return existsSync(join(KNOWLEDGE, d, 'scripts'));
  });
}

export function readJSON(p, dflt = null) {
  if (!existsSync(p)) return dflt;
  const txt = readFileSync(p, 'utf8').trim();
  return txt ? JSON.parse(txt) : dflt;
}
export function writeJSON(p, obj) {
  writeFileSync(p, JSON.stringify(obj, null, 2) + '\n');
}

// --k v / --k=v / --flag / 位置参数(_)
export function parseFlags(args = []) {
  const out = { _: [] };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const eq = /^--([^=]+)=(.*)$/.exec(a);
    if (eq) { out[eq[1]] = eq[2]; continue; }
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--')) out[key] = true;
      else { out[key] = next; i++; }
    } else out._.push(a);
  }
  return out;
}

// 列出所有原子脚本文件（各面 scripts/ 下的顶层 .js，排除 lib/、auth.setup、_模板）。
export function listAtomFiles() {
  const files = [];
  for (const face of listFaces()) {
    const dir = join(KNOWLEDGE, face, 'scripts');
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.js')) continue;
      if (name.startsWith('_') || name === 'auth.setup.js') continue;
      const p = join(dir, name);
      if (statSync(p).isFile()) files.push(p);
    }
  }
  return files;
}

export function listFlowFiles() {
  const dir = join(KNOWLEDGE, 'flows');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => n.endsWith('.flow.js') && !n.startsWith('_'))
    .map((n) => join(dir, n));
}

// 通过 import 读取模块的 meta（原子/flow 均把执行体用 isMain 守卫，故 import 不会触发运行）。
export async function loadMeta(absFile) {
  const mod = await import(pathToFileURL(absFile).href + `?t=${statSync(absFile).mtimeMs}`);
  return mod;
}

// 构建 id → 绝对文件路径 索引（原子 + flow）。
export async function loadIdIndex() {
  const map = new Map();
  for (const f of [...listAtomFiles(), ...listFlowFiles()]) {
    try {
      const mod = await loadMeta(f);
      if (mod?.meta?.id) map.set(mod.meta.id, f);
    } catch { /* 解析失败的留给 gate 报告 */ }
  }
  return map;
}
