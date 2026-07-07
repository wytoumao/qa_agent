// 回放保鲜 = 回归测试（同一件事）。按面跑 auth，再跑原子、flow；上游 auth 挂则下游标 blocked 跳过。
// 更新 registry：成功→verified_at 刷新、连败清零；失败→consecutive_failures++，达阈值转 stale。
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  ROOT, KNOWLEDGE, REGISTRY, readJSON, writeJSON, parseFlags,
  listFaces, listAtomFiles, listFlowFiles, loadMeta, loadIdIndex,
} from './_util.js';
import { runFlow } from '../knowledge/shared/lib/flow-runner.js';

const STALE_AFTER = 2; // 连续 2 次回放失败 → stale（与 design §6.1/§7.2 同口径）
const ARTIFACTS = join(ROOT, 'artifacts');
const nowISO = () => new Date().toISOString();

function runScript(file, env, testArgs = {}) {
  // 中段转换型原子用 meta.testArgs 提供代表性输入（与 gate 真跑同口径）。
  const cli = [file, `--env=${env}`, ...Object.entries(testArgs).map(([k, v]) => `--${k}=${v}`)];
  // 单次失败原地重试 1 次（排除环境抖动）。
  for (let attempt = 0; attempt < 2; attempt++) {
    const r = spawnSync('node', cli, { encoding: 'utf8' });
    if (r.status === 0) return { ok: true };
    if (attempt === 1) return { ok: false, err: (r.stderr || r.stdout || '').trim().split('\n').pop() };
  }
}

export async function replay(args) {
  const flags = parseFlags(args);
  const env = flags.env || 'test';
  const registry = readJSON(REGISTRY, {});
  const idIndex = await loadIdIndex();

  // 1) 各面 auth 冒烟（缺 auth.setup 视为无需登录 → ok）。
  const faceAuth = {};
  for (const face of listFaces()) {
    const auth = join(KNOWLEDGE, face, 'scripts', 'auth.setup.js');
    if (!existsSync(auth)) { faceAuth[face] = true; continue; }
    const r = spawnSync('node', [auth, `--env=${env}`], { encoding: 'utf8' });
    faceAuth[face] = r.status === 0;
    if (!faceAuth[face]) console.warn(`⚠ ${face} 面登录失败 → 该面原子将标 blocked`);
  }

  // 2) 选择回放目标。
  const wantId = flags.id;
  const wantSurface = flags.surface ? String(flags.surface).split(',') : null;
  const onlyStale = flags['only-stale'];
  const pick = (id, meta) => {
    if (wantId) return id === wantId;
    if (onlyStale && registry[id]?.status !== 'stale') return false;
    if (wantSurface) {
      const needs = registry[id]?.needs || (meta.surface ? [meta.surface] : []);
      return wantSurface.some((s) => needs.includes(s));
    }
    return true;
  };

  let verified = 0, failed = 0, blocked = 0;
  const report = [];

  // 3) 原子
  for (const file of listAtomFiles()) {
    let meta; try { meta = (await loadMeta(file)).meta; } catch { continue; }
    if (!meta?.id || !pick(meta.id, meta)) continue;
    const entry = registry[meta.id] || (registry[meta.id] = { status: 'pending', consecutive_failures: 0 });

    if (faceAuth[meta.surface] === false) {
      entry.status = 'blocked'; blocked++;
      report.push({ id: meta.id, state: 'blocked', root: `${meta.surface}.auth 失败` });
      continue;
    }
    const r = runScript(file, env, meta.testArgs || {});
    if (r.ok) {
      entry.status = 'verified'; entry.verified_at = nowISO(); entry.consecutive_failures = 0; verified++;
    } else {
      entry.consecutive_failures = (entry.consecutive_failures || 0) + 1; failed++;
      if (entry.consecutive_failures >= STALE_AFTER) entry.status = 'stale';
      report.push({ id: meta.id, state: 'fail', root: r.err });
    }
  }

  // 4) flow（任一所需面 blocked → flow blocked）
  for (const file of listFlowFiles()) {
    let mod; try { mod = await loadMeta(file); } catch { continue; }
    const meta = mod.meta;
    if (!meta?.id || !pick(meta.id, meta)) continue;
    const entry = registry[meta.id] || (registry[meta.id] = { status: 'pending', consecutive_failures: 0 });
    const faces = registry[meta.id]?.needs || [...new Set(mod.steps.map((s) => s.run.split('.')[0]))];
    const blockedFace = faces.find((f) => faceAuth[f] === false);
    if (blockedFace) {
      entry.status = 'blocked'; blocked++;
      report.push({ id: meta.id, state: 'blocked', root: `${blockedFace}.auth 失败` });
      continue;
    }
    const plan = mod.steps.map((s) => ({ ...s, file: idIndex.get(s.run) }));
    const res = runFlow(plan, { env, artifactsDir: ARTIFACTS });
    if (res.ok) { entry.status = 'verified'; entry.verified_at = nowISO(); entry.consecutive_failures = 0; verified++; }
    else {
      entry.consecutive_failures = (entry.consecutive_failures || 0) + 1; failed++;
      if (entry.consecutive_failures >= STALE_AFTER) entry.status = 'stale';
      report.push({ id: meta.id, state: 'fail', root: '步骤失败' });
    }
  }

  writeJSON(REGISTRY, registry);
  console.log(`\n回放: ${verified} verified, ${failed} failed, ${blocked} blocked。`);
  for (const r of report) console.log(`  ${r.state === 'blocked' ? '⊘' : '✗'} ${r.id}  根因: ${r.root}`);
  return failed ? 1 : 0;
}
