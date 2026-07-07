// 分步执行 flow：整条回放 / 跑到某步停(--until) / 断点续跑(--from --run N) / 干跑(--dry-run)。
// flow 是数据（步骤表），执行引擎在 knowledge/shared/lib/flow-runner.js。
import { join } from 'node:path';
import { ROOT, parseFlags, loadIdIndex, listFlowFiles, loadMeta } from './_util.js';
import { runFlow } from '../knowledge/shared/lib/flow-runner.js';

const ARTIFACTS = join(ROOT, 'artifacts');

export async function flow(args) {
  const flags = parseFlags(args);
  const wantRaw = flags._[0];
  if (!wantRaw) { console.error('用法: runner flow <id> [--until s] [--from s --run N] [--dry-run] [--env test]'); return 2; }
  // <id> 裸名(reset-ios)或全名(flow.reset-ios)均可。
  const want = wantRaw.startsWith('flow.') ? wantRaw : `flow.${wantRaw}`;

  let target = null;
  for (const file of listFlowFiles()) {
    const mod = await loadMeta(file);
    if (mod.meta?.id === want) { target = { mod, file }; break; }
  }
  if (!target) { console.error(`未找到 flow: ${want}`); return 1; }

  const idIndex = await loadIdIndex();
  const plan = target.mod.steps.map((s) => ({ ...s, file: idIndex.get(s.run) }));

  const res = runFlow(plan, {
    until: flags.until, from: flags.from, run: flags.run,
    dryRun: flags['dry-run'], env: flags.env || 'test', artifactsDir: ARTIFACTS,
  });
  return res.ok ? 0 : 1;
}
