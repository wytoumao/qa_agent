// 入库门禁：一切写入过门禁（铁律）。对 inbox 里的 .js（原子/flow）执行检查清单，
// 通过则移入正库 + 更新 registry + 重生成该面 SKILL.md。
//
// 关键：原子的相对 import（./auth.setup.js、../../shared/lib/...）只在它落到
// knowledge/<face>/scripts/ 后才解析得到，故 gate 先按「静态读出的 surface」把文件移到目标位，
// 再 import/推导/真跑；任一步失败则移回 inbox（等价于"未通过"）。
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, statSync, renameSync, mkdirSync } from 'node:fs';
import { join, basename, relative, dirname } from 'node:path';
import {
  ROOT, KNOWLEDGE, INBOX, REGISTRY,
  readJSON, writeJSON, parseFlags, loadMeta, loadIdIndex,
} from './_util.js';
import { deriveFaces } from './needs.js';
import { regenerateSkill } from './skill.js';
import { runFlow, SPAWN_OPTS, parseAtomStdout } from '../knowledge/shared/lib/flow-runner.js';

const ARTIFACTS = join(ROOT, 'artifacts');

const SECRET_RE = /\b(password|passwd|secret|token|api[_-]?key|cookie|authorization)\b\s*[:=]\s*['"][^'"\s]{4,}/i;
const ATOM_META = ['id', 'surface', 'kind', 'cost', 'staleness', 'source', 'provides'];
const FLOW_META = ['id', 'kind', 'source'];
const COSTS = ['free', 'costly'];

const gitHead = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : 'nogit';
};
const nowISO = () => new Date().toISOString();
const staticField = (src, key) => (new RegExp(`${key}\\s*:\\s*['"]([^'"]+)['"]`).exec(src)?.[1]) ?? null;

function collectInbox(root, ext) {
  if (!existsSync(root)) return [];
  if (statSync(root).isFile()) return root.endsWith(ext) ? [root] : [];
  const out = [];
  (function walk(dir) {
    for (const n of readdirSync(dir)) {
      if (n.startsWith('.')) continue;
      const p = join(dir, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n.endsWith(ext)) out.push(p);
    }
  })(root);
  return out;
}

const nodeCheck = (file) => {
  const r = spawnSync('node', ['--check', file], { encoding: 'utf8' });
  return r.status === 0 ? null : (r.stderr || 'parse error').trim().split('\n')[0];
};
const secretScan = (file) => {
  const line = readFileSync(file, 'utf8').split('\n').findIndex((l) => SECRET_RE.test(l));
  return line >= 0 ? `疑似硬编码凭据 @ line ${line + 1}（只许 process.env）` : null;
};
const move = (from, to) => { mkdirSync(dirname(to), { recursive: true }); renameSync(from, to); };

async function gateAtom(inboxFile, src, registry) {
  const surface = staticField(src, 'surface');
  if (!surface) return { ok: false, reason: 'meta 缺 surface' };
  const dest = join(KNOWLEDGE, surface, 'scripts', basename(inboxFile));

  move(inboxFile, dest);                                  // 先落位，相对 import 才解析得到
  const rollback = (reason) => { move(dest, inboxFile); return { ok: false, reason }; };

  let mod;
  try { mod = await loadMeta(dest); } catch (e) { return rollback(`加载失败 ${e.message}`); }
  const meta = mod.meta || {};
  const missing = ATOM_META.filter((k) => meta[k] === undefined);
  if (missing.length) return rollback(`meta 缺字段: ${missing.join(', ')}`);
  if (!COSTS.includes(meta.cost)) return rollback(`meta.cost 必须是 ${COSTS.join('|')}（costly=真金白银/不可逆/有配额，回归默认跳过）`);

  const { faces, unknownFiles } = deriveFaces(dest);
  if (unknownFiles.length) return rollback(`import 无法归入任一已知面: ${unknownFiles.map((f) => relative(KNOWLEDGE, f)).join(', ')}`);
  const redundant = (meta.needs_manual || []).filter((m) => faces.includes(m));
  if (redundant.length) console.warn(`  ⚠ needs_manual 冗余(import 已覆盖): ${redundant.join(', ')}`);

  const sec = secretScan(dest);
  if (sec) return rollback(sec);

  // 真跑：中段转换型原子（需上游数据的）用 meta.testArgs 提供代表性输入(fixture)。
  // costly 原子的自动真跑只发生在 gate 当场（入库或修改后重验）；回归默认不再自动跑它。
  if (meta.cost === 'costly') console.log(`  💰 ${meta.id} 是 costly 原子，gate 当场真跑一次（此后回归默认不再自动跑它）`);
  const testArgs = meta.testArgs || {};
  const cli = [dest, '--env=test', ...Object.entries(testArgs).map(([k, v]) => `--${k}=${v}`)];
  const run = spawnSync('node', cli, SPAWN_OPTS);
  if (run.status !== 0) return rollback(`真跑失败(exit ${run.status}): ${(run.stderr || run.stdout || '').trim().split('\n').pop()}`);
  // 「exit 0 且断言过」的后半句：最后一行必须是 {ok:true}（契约④）——忘了 emit / 提前退出的脚本不算过。
  const out = parseAtomStdout(run.stdout || '');
  if (out?.ok !== true) return rollback(`真跑 exit 0 但最后一行不是 {ok:true}（契约④结构化输出+断言）: ${((run.stdout || '').trim().split('\n').pop() || '(无输出)').slice(0, 120)}`);

  return { ok: true, id: meta.id, surface, kind: 'procedure', needs: faces, cost: meta.cost, dest };
}

async function gateFlow(inboxFile, src, idIndex, registry) {
  const dest = join(KNOWLEDGE, 'flows', basename(inboxFile));
  move(inboxFile, dest);
  const rollback = (reason) => { move(dest, inboxFile); return { ok: false, reason }; };

  let mod;
  try { mod = await loadMeta(dest); } catch (e) { return rollback(`加载失败 ${e.message}`); }
  const meta = mod.meta || {};
  const missing = FLOW_META.filter((k) => meta[k] === undefined);
  if (missing.length) return rollback(`flow meta 缺字段: ${missing.join(', ')}`);
  if (!Array.isArray(mod.steps) || !mod.steps.length) return rollback('flow 缺 steps 步骤表');

  const faces = new Set();
  for (const s of mod.steps) {
    if (!idIndex.get(s.run)) return rollback(`步骤 ${s.id} 的原子 ${s.run} 不存在`);
    faces.add(s.run.split('.')[0]);
  }
  // cost 从步骤原子推导（任一 costly → 整条 costly），与 needs 同为生成范式、不手写。
  // fail-closed：registry 查不到 cost 的步骤按 costly 对待（宁可保守，不烧错钱）。
  const nonFree = mod.steps.filter((s) => registry[s.run]?.cost !== 'free').map((s) => s.run);
  const cost = nonFree.length ? 'costly' : 'free';
  if (nonFree.length) console.log(`  💰 ${meta.id} 含 costly（或 cost 未知）步骤：${nonFree.join(', ')}——gate 当场整条真跑一次，此后回归默认跳过整条 flow`);

  // ④ 真跑一次：整条回放 exit 0
  const plan = mod.steps.map((s) => ({ ...s, file: idIndex.get(s.run) }));
  const res = runFlow(plan, { env: 'test', artifactsDir: ARTIFACTS });
  if (!res.ok) return rollback('flow 真跑失败（见上方步骤输出）');

  return { ok: true, id: meta.id, surface: null, kind: 'flow', needs: [...faces].sort(), cost, dest };
}

export async function gate(args) {
  const flags = parseFlags(args);
  const target = flags._[0] || INBOX;
  const files = collectInbox(target, '.js');
  const mdCount = collectInbox(target, '.md').length;
  if (mdCount) console.log(`（注：inbox 有 ${mdCount} 个 .md 事实/经验；本 skeleton 只自动门禁 .js，notes 归属待接入）\n`);
  if (!files.length) { console.log('inbox 无待入库的 .js。'); return 0; }

  const registry = readJSON(REGISTRY, {});
  const touchedFaces = new Set();
  let pass = 0, fail = 0;

  // 先原子、后 flow（flow 的 run 需引用已入库的原子）。
  const parsed = files.map((f) => ({ f, src: readFileSync(f, 'utf8') }));
  const atoms = parsed.filter((p) => staticField(p.src, 'kind') !== 'flow');
  const flows = parsed.filter((p) => staticField(p.src, 'kind') === 'flow');

  const commit = (r) => {
    registry[r.id] = {
      status: 'verified', kind: r.kind, surface: r.surface, needs: r.needs, cost: r.cost,
      verified_at: nowISO(), verified_commit: gitHead(), consecutive_failures: 0, last_used: null,
    };
    if (r.surface) touchedFaces.add(r.surface);
    pass++;
    console.log(`✓ ${r.id}  needs=[${r.needs.join(',')}]  → ${relative(ROOT, r.dest)}`);
  };

  for (const { f, src } of atoms) {
    const lint = nodeCheck(f);
    if (lint) { fail++; console.error(`✗ ${basename(f)}: 语法错误 — ${lint}`); continue; }
    const id = staticField(src, 'id');
    if (!id) { fail++; console.error(`✗ ${basename(f)}: 缺 meta.id`); continue; }
    const r = await gateAtom(f, src, registry);
    if (r.ok) commit(r); else { fail++; console.error(`✗ ${id}: ${r.reason}`); }
  }

  const idIndex = await loadIdIndex(); // 原子已入库，重建索引给 flow 用
  for (const { f, src } of flows) {
    const lint = nodeCheck(f);
    if (lint) { fail++; console.error(`✗ ${basename(f)}: 语法错误 — ${lint}`); continue; }
    const id = staticField(src, 'id');
    const r = await gateFlow(f, src, idIndex, registry);
    if (r.ok) commit(r); else { fail++; console.error(`✗ ${id || basename(f)}: ${r.reason}`); }
  }

  writeJSON(REGISTRY, registry);
  for (const face of touchedFaces) await regenerateSkill(face);
  console.log(`\n门禁: ${pass} 通过, ${fail} 拒收。`);
  return fail ? 1 : 0;
}
