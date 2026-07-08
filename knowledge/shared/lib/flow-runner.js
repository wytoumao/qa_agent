// flow-runner —— flow 的执行引擎（纯技术复用，不依赖 runner/）。
// flow 是数据（步骤表），控制流在这里。支持整条回放 / 跑到某步停 / 断点续跑 / 干跑。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// 解析原子最后一行 JSON 输出。
export function parseAtomStdout(stdout) {
  const lines = stdout.trim().split('\n').filter(Boolean);
  const last = lines[lines.length - 1];
  try { return JSON.parse(last); } catch { return null; }
}

// 无人值守防挂死：stdin 直接关闭（脚本若等交互输入立即拿到 EOF），单步超时强杀。
// 默认 5 分钟，可用 QA_ATOM_TIMEOUT_MS 环境变量调整（真实 UI flow 偏慢时调大）。
export const ATOM_TIMEOUT_MS = Number(process.env.QA_ATOM_TIMEOUT_MS) || 300000;
export const SPAWN_OPTS = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: ATOM_TIMEOUT_MS };

function nextRunId(artifactsDir) {
  if (!existsSync(artifactsDir)) mkdirSync(artifactsDir, { recursive: true });
  const used = readdirSync(artifactsDir)
    .map((n) => /^run-(\d+)\.json$/.exec(n))
    .filter(Boolean)
    .map((m) => Number(m[1]));
  return (used.length ? Math.max(...used) : 0) + 1;
}

/**
 * @param plan  [{ id, run, file, args }]  已由调用方把 step.run(id) 解析成 file
 * @param opts  { until, from, run, dryRun, env, artifactsDir }
 * @returns { runId, ctx, ran:[stepId], stoppedAt, ok }
 */
export function runFlow(plan, opts = {}) {
  const { until, from, dryRun = false, env = 'test', artifactsDir } = opts;
  const runId = opts.run ? Number(opts.run) : nextRunId(artifactsDir);
  const ctxPath = artifactsDir ? join(artifactsDir, `run-${runId}.json`) : null;

  // 断点续跑：重灌上游 ctx。
  let ctx = {};
  if (from && ctxPath && existsSync(ctxPath)) {
    ctx = JSON.parse(readFileSync(ctxPath, 'utf8')).ctx || {};
  }

  const startIdx = from ? plan.findIndex((s) => s.id === from) : 0;
  if (from && startIdx < 0) throw new Error(`--from 指向不存在的步骤: ${from}`);

  if (dryRun) {
    console.log(`[dry-run] flow 计划（env=${env}）:`);
    plan.forEach((s, i) => console.log(`  ${i + 1}. ${s.id}  → ${s.run}${s.file ? '' : '  (⚠ 原子未找到)'}`));
    return { runId, ctx, ran: [], stoppedAt: null, ok: true };
  }

  const ran = [];
  let ok = true, stoppedAt = null;
  for (let i = startIdx; i < plan.length; i++) {
    const step = plan[i];
    if (!step.file) { console.error(`✗ ${step.id}: 原子 ${step.run} 未找到`); ok = false; break; }

    const argObj = typeof step.args === 'function' ? step.args(ctx) : (step.args || {});
    const cliArgs = [step.file, `--env=${env}`];
    for (const [k, v] of Object.entries(argObj)) cliArgs.push(`--${k}=${v}`);

    const r = spawnSync('node', cliArgs, SPAWN_OPTS);
    const out = parseAtomStdout(r.stdout || '');
    if (r.stderr) process.stderr.write(r.stderr);
    ctx[step.id] = out || {
      ok: false,
      _raw: (r.stdout || '').trim(),
      ...(r.signal ? { _killed: `超时(${ATOM_TIMEOUT_MS}ms)或被杀(${r.signal})` } : {}),
    };
    ran.push(step.id);
    // 步骤成功 = exit 0 且最后一行是 {ok:true}（契约④双保险：忘了 emit / 提前退出的脚本不算过）。
    const stepOk = r.status === 0 && !!out && out.ok === true;
    console.log(`${stepOk ? '✓' : '✗'} ${step.id}  ${JSON.stringify(ctx[step.id])}`);

    if (!stepOk) { ok = false; break; }
    if (until && step.id === until) { stoppedAt = until; break; }
  }

  if (ctxPath) writeFileSync(ctxPath, JSON.stringify({ runId, ran, stoppedAt, ctx }, null, 2) + '\n');
  if (stoppedAt) console.log(`\n⏸  停在 ${stoppedAt}（run-${runId}）。续跑: --from <下一步> --run ${runId}`);
  return { runId, ctx, ran, stoppedAt, ok };
}
