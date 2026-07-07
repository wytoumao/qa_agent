// 从 import 图推导一个脚本触及的「面集合」（含自身面）。
// 用途：发版→回放范围映射、blocked 传播。不是运行顺序（同面内顺序由原子自解决前置保证）。
//
// 说明：这里用零依赖的正则扫描静态 import/export-from。生产可换 es-module-lexer
// 覆盖更多语法边界（design §3.1）；对本库「跨面必须走对方 lib 的相对 import」纪律，正则版已够。
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { classifyPath } from './_util.js';

const FROM_RE = /(?:^|\s)(?:import|export)\b[^;'"]*?\bfrom\s*['"](\.[^'"]+)['"]/g;
const BARE_RE = /(?:^|\s)import\s*['"](\.[^'"]+)['"]/g;
const DYN_RE = /\bimport\s*\(\s*['"](\.[^'"]+)['"]\s*\)/g;

function resolveSpec(fromFile, spec) {
  const base = resolve(dirname(fromFile), spec);
  for (const cand of [base, base + '.js', base + '/index.js']) {
    if (existsSync(cand)) return cand;
  }
  return null;
}

// 返回 { faces:[...], unresolvedUnderKnowledge:[...], external:[...] }
export function deriveFaces(entryFile) {
  const seen = new Set();
  const faces = new Set();
  const unknown = []; // 落在 knowledge/ 下但归不进任何已知面 —— gate 据此硬失败
  const stack = [resolve(entryFile)];

  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);

    const c = classifyPath(file);
    if (c.kind === 'face') faces.add(c.face);
    if (c.kind === 'unknown') unknown.push(file);

    let src;
    try { src = readFileSync(file, 'utf8'); } catch { continue; }

    const specs = new Set();
    for (const re of [FROM_RE, BARE_RE, DYN_RE]) {
      let m; re.lastIndex = 0;
      while ((m = re.exec(src))) specs.add(m[1]);
    }
    for (const spec of specs) {
      const r = resolveSpec(file, spec);
      if (r) stack.push(r);
      // 解析不到的相对路径交给 gate 的 --check / 真跑去暴露，这里不误报。
    }
  }
  return { faces: [...faces].sort(), unknownFiles: unknown };
}
