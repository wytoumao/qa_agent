#!/usr/bin/env node
// runner —— 知识库的门禁/回放/分步/淘汰/摘要 引擎。
// 用法: runner <gate|replay|flow|sweep|status> [args]
import { gate } from './gate.js';
import { replay } from './replay.js';
import { flow } from './flow.js';
import { sweep } from './sweep.js';
import { status } from './status.js';

const COMMANDS = { gate, replay, flow, sweep, status };

const [cmd, ...rest] = process.argv.slice(2);
const fn = COMMANDS[cmd];

if (!fn) {
  console.error('用法: runner <gate|replay|flow|sweep|status> [args]');
  console.error('  gate   [inbox/路径]                       入库门禁：真跑+秘密扫描+needs推导，过则入库');
  console.error('  replay [--surface X] [--id x] [--only-stale] [--include-costly]  手动一键全量回归（costly 默认跳过；不配定时任务）');
  console.error('  flow   <id> [--until s] [--from s --run N] [--dry-run]  分步执行 flow');
  console.error('  sweep  [--report]                          淘汰扫描');
  console.error('  status                                     摘要');
  process.exit(2);
}

try {
  const code = await fn(rest);
  process.exit(typeof code === 'number' ? code : 0);
} catch (e) {
  console.error(`[runner ${cmd}] 失败:`, e?.stack || e);
  process.exit(1);
}
