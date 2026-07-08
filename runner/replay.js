// 手动一键全量回归（回放=回归，同一件事；不做定时跑——决策 2026-07-08）：
// 按面跑 auth，再跑原子、flow；上游 auth 挂则下游标 blocked 跳过。
// cost=costly 的条目（真金白银/不可逆）默认跳过：--include-costly 强制全跑，--id 显式点名放行。
// 防烧钱一律 fail-closed：cost 缺失/取值非法 → 按 costly 对待（宁可跳过，不烧错钱）；
// flow 的 cost 按「registry 快照 ∪ 当前步骤原子」现算——步骤原子后来变 costly 也拦得住。
// 更新 registry：成功→verified_at 刷新、连败清零；失败→consecutive_failures++，达阈值转 stale。
// 结果落 artifacts/replay-latest.json（含本次范围与跳过清单）；退出码 = 有 failed 或 blocked ? 1 : 0。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  ROOT, KNOWLEDGE, REGISTRY, readJSON, writeJSON, parseFlags,
  listFaces, listAtomFiles, listFlowFiles, loadMeta, loadIdIndex,
} from './_util.js';
import { runFlow, SPAWN_OPTS, ATOM_TIMEOUT_MS, parseAtomStdout } from '../knowledge/shared/lib/flow-runner.js';

const STALE_AFTER = 2; // 连续 2 次真跑失败 → stale（计数单位=次真跑，与 design §6.1/§7.2 同口径）
const ARTIFACTS = join(ROOT, 'artifacts');
const nowISO = () => new Date().toISOString();

// fail-closed：只有明确的 'free' 才算 free，缺失/非法一律按 costly。
const normCost = (c) => (c === 'free' ? 'free' : 'costly');

const spawnErr = (r) =>
  r.signal ? `超时(${ATOM_TIMEOUT_MS}ms)或被杀(${r.signal})`
           : (r.stderr || r.stdout || '').trim().split('\n').pop();

function runScript(file, env, testArgs = {}, attempts = 2) {
  // 中段转换型原子用 meta.testArgs 提供代表性输入（与 gate 真跑同口径）。
  // 失败原地重试 1 次排除环境抖动；costly 原子不重试（attempts=1），失败即失败，不烧第二遍。
  // 成功 = exit 0 且最后一行是 {ok:true}（契约④双保险：忘了 emit / 提前退出的脚本不算过）。
  const cli = [file, `--env=${env}`, ...Object.entries(testArgs).map(([k, v]) => `--${k}=${v}`)];
  let last;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const r = spawnSync('node', cli, SPAWN_OPTS);
    const out = parseAtomStdout(r.stdout || '');
    if (r.status === 0 && out?.ok === true) return { ok: true };
    last = {
      ok: false,
      err: r.status === 0
        ? `exit 0 但最后一行不是 {ok:true}（违反契约④）: ${((r.stdout || '').trim().split('\n').pop() || '(无输出)').slice(0, 120)}`
        : spawnErr(r),
    };
  }
  return last;
}

export async function replay(args) {
  const flags = parseFlags(args);
  const env = flags.env || 'test';
  // 严格解析：只有裸 --include-costly 或 =true 才放行（--include-costly=false 曾被 !! 误判为 true）。
  const includeCostly = flags['include-costly'] === true || flags['include-costly'] === 'true';
  const wantId = flags.id;
  const registry = readJSON(REGISTRY, {});
  const idIndex = await loadIdIndex();

  // 1) 各面 auth 冒烟（缺 auth.setup 视为无需登录 → ok）。
  const faceAuth = {};
  for (const face of listFaces()) {
    const auth = join(KNOWLEDGE, face, 'scripts', 'auth.setup.js');
    if (!existsSync(auth)) { faceAuth[face] = true; continue; }
    const r = spawnSync('node', [auth, `--env=${env}`], SPAWN_OPTS);
    faceAuth[face] = r.status === 0;
    if (!faceAuth[face]) console.warn(`⚠ ${face} 面登录失败 → 该面原子将标 blocked`);
  }

  // 2) 选择回放目标。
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

  // costly 放行规则：--include-costly 全放行；--id 显式点名放行（人深思后的动作）+ 警告；批量选择一律跳过。
  const costGate = (id, cost) => {
    if (cost !== 'costly' || includeCostly) return 'run';
    if (wantId) { console.warn(`⚠ ${id} 是 costly 条目（真金白银），按显式 --id 点名真跑`); return 'run'; }
    return 'skip';
  };

  let verified = 0, failed = 0, blocked = 0;
  const issues = [];
  const skipped = [];

  // 库完整性：加载失败的文件不许静默吞——不跑但全绿是最危险的假象。
  const loadFail = (file, e) => {
    const name = relative(ROOT, file);
    const root = `加载失败: ${String(e?.message || e).split('\n')[0]}`;
    failed++;
    console.log(`✗ ${name}  ${root}`);
    issues.push({ id: name, state: 'fail', root });
  };

  // 3) 原子
  for (const file of listAtomFiles()) {
    let meta;
    try { meta = (await loadMeta(file)).meta; } catch (e) { loadFail(file, e); continue; }
    if (!meta?.id || !pick(meta.id, meta)) continue;
    const entry = registry[meta.id] || (registry[meta.id] = { status: 'pending', consecutive_failures: 0 });
    const cost = normCost(meta.cost ?? entry.cost);

    if (costGate(meta.id, cost) === 'skip') {
      console.log(`⏭ ${meta.id}  (costly，默认跳过；--include-costly 强制)`);
      skipped.push({ id: meta.id, reason: 'costly' });
      continue;
    }
    if (faceAuth[meta.surface] === false) {
      entry.status = 'blocked'; blocked++;
      console.log(`⊘ ${meta.id}  blocked: ${meta.surface}.auth 失败`);
      issues.push({ id: meta.id, state: 'blocked', root: `${meta.surface}.auth 失败` });
      continue;
    }
    const r = runScript(file, env, meta.testArgs || {}, cost === 'costly' ? 1 : 2);
    if (r.ok) {
      entry.status = 'verified'; entry.verified_at = nowISO(); entry.consecutive_failures = 0; verified++;
      console.log(`✓ ${meta.id}`);
    } else {
      entry.consecutive_failures = (entry.consecutive_failures || 0) + 1; failed++;
      if (entry.consecutive_failures >= STALE_AFTER) entry.status = 'stale';
      console.log(`✗ ${meta.id}  ${r.err}`);
      issues.push({ id: meta.id, state: 'fail', root: r.err });
    }
  }

  // 4) flow：cost = registry 快照 ∪ 步骤原子现状（任一 costly/未知 → costly，防旧快照放行）；
  //    任一所需面 auth 挂 → flow 标 blocked。
  for (const file of listFlowFiles()) {
    let mod;
    try { mod = await loadMeta(file); } catch (e) { loadFail(file, e); continue; }
    const meta = mod.meta;
    if (!meta?.id || !pick(meta.id, meta)) continue;
    const entry = registry[meta.id] || (registry[meta.id] = { status: 'pending', consecutive_failures: 0 });
    const cost = (entry.cost === 'costly'
      || mod.steps.some((s) => normCost(registry[s.run]?.cost) === 'costly')) ? 'costly' : 'free';

    if (costGate(meta.id, cost) === 'skip') {
      console.log(`⏭ ${meta.id}  (含 costly 步骤，默认跳过；--include-costly 强制)`);
      skipped.push({ id: meta.id, reason: '含 costly 步骤' });
      continue;
    }
    const faces = entry.needs || [...new Set(mod.steps.map((s) => s.run.split('.')[0]))];
    const blockedFace = faces.find((f) => faceAuth[f] === false);
    if (blockedFace) {
      entry.status = 'blocked'; blocked++;
      console.log(`⊘ ${meta.id}  blocked: ${blockedFace}.auth 失败`);
      issues.push({ id: meta.id, state: 'blocked', root: `${blockedFace}.auth 失败` });
      continue;
    }
    const plan = mod.steps.map((s) => ({ ...s, file: idIndex.get(s.run) }));
    const res = runFlow(plan, { env, artifactsDir: ARTIFACTS });
    if (res.ok) {
      entry.status = 'verified'; entry.verified_at = nowISO(); entry.consecutive_failures = 0; verified++;
      console.log(`✓ ${meta.id}`);
    } else {
      entry.consecutive_failures = (entry.consecutive_failures || 0) + 1; failed++;
      if (entry.consecutive_failures >= STALE_AFTER) entry.status = 'stale';
      const failStep = res.ran[res.ran.length - 1];
      const root = failStep
        ? `步骤 ${failStep} 失败: ${JSON.stringify(res.ctx[failStep]).slice(0, 200)}`
        : '未跑起任何步骤（原子文件缺失？）';
      console.log(`✗ ${meta.id}  ${root}`);
      issues.push({ id: meta.id, state: 'fail', root });
    }
  }

  writeJSON(REGISTRY, registry);
  mkdirSync(ARTIFACTS, { recursive: true });
  writeJSON(join(ARTIFACTS, 'replay-latest.json'), {
    at: nowISO(), env,
    scope: { id: wantId || null, surface: flags.surface || null, only_stale: !!onlyStale, include_costly: includeCostly },
    summary: { verified, failed, blocked, skipped_costly: skipped.length },
    skipped, issues,
  });

  console.log(`\n回归结果: ${verified} verified, ${failed} failed, ${blocked} blocked, ${skipped.length} skipped(costly)。`);
  for (const r of issues) console.log(`  ${r.state === 'blocked' ? '⊘' : '✗'} ${r.id}  根因: ${r.root}`);
  console.log('详情: artifacts/replay-latest.json');
  // blocked ≠ 测试失败，但意味着这次回归没验证到位（auth 根因在上面）——一键回归不许把它报成成功。
  return failed || blocked ? 1 : 0;
}
