// flow-runner —— flow 的执行引擎（纯技术复用，不依赖 runner/）。
// flow 是数据（步骤表），控制流在这里。支持整条回放 / 跑到某步停 / 断点续跑 / 干跑。
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// 解析原子最后一行 JSON 输出。
function parseAtomStdout(stdout) {
  const lines = stdout.trim().split('\n').filter(Boolean);
  const last = lines[lines.length - 1];
  try { return JSON.parse(last); } catch { return null; }
}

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

    const r = spawnSync('node', cliArgs, { encoding: 'utf8' });
    const out = parseAtomStdout(r.stdout || '');
    if (r.stderr) process.stderr.write(r.stderr);
    ctx[step.id] = out || { ok: false, _raw: (r.stdout || '').trim() };
    ran.push(step.id);
    console.log(`${r.status === 0 ? '✓' : '✗'} ${step.id}  ${JSON.stringify(ctx[step.id])}`);

    if (r.status !== 0) { ok = false; break; }
    if (until && step.id === until) { stoppedAt = until; break; }
  }

  if (ctxPath) writeFileSync(ctxPath, JSON.stringify({ runId, ran, stoppedAt, ctx }, null, 2) + '\n');
  if (stoppedAt) console.log(`\n⏸  停在 ${stoppedAt}（run-${runId}）。续跑: --from <下一步> --run ${runId}`);
  return { runId, ctx, ran, stoppedAt, ok };
}
