// 淘汰扫描：按阈值把 stale 归档、无引用报候选。一切淘汰 = 挪 archive/ + 出索引，不物理删除。
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join, basename } from 'node:path';
import { ROOT, KNOWLEDGE, REGISTRY, readJSON, writeJSON, parseFlags, loadIdIndex } from './_util.js';

const ARCHIVE = join(ROOT, 'archive');
const DAY = 86400e3;
const STALE_ARCHIVE_DAYS = 14;   // stale 满 14 天未修 → archived
const UNUSED_REPORT_DAYS = 90;   // verified 但 90 天无引用 → 淘汰候选（仅报告）
const GOTCHA_ARCHIVE_DAYS = 180; // 经验 180 天 seen 无增长 → archived（notes 层，skeleton 只提示）

const ageDays = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / DAY : Infinity);

export async function sweep(args) {
  const flags = parseFlags(args);
  const reportOnly = flags.report || flags['report'];
  const registry = readJSON(REGISTRY, {});
  const idIndex = await loadIdIndex();

  const archived = [], unusedCandidates = [];
  for (const [id, e] of Object.entries(registry)) {
    if (e.status === 'stale' && ageDays(e.stale_at || e.verified_at) > STALE_ARCHIVE_DAYS) {
      if (!reportOnly) {
        const file = idIndex.get(id);
        if (file && existsSync(file)) {
          const rel = file.slice(KNOWLEDGE.length + 1);
          const dest = join(ARCHIVE, rel);
          mkdirSync(join(dest, '..'), { recursive: true });
          renameSync(file, dest);
          e.status = 'archived'; e.archived_at = new Date().toISOString();
        }
      }
      archived.push(id);
    }
    if (e.status === 'verified' && ageDays(e.last_used) > UNUSED_REPORT_DAYS) {
      unusedCandidates.push(id); // 事实类只归档、永不自动删；这里只报告
    }
  }

  if (!reportOnly) writeJSON(REGISTRY, registry);
  console.log(`淘汰扫描${reportOnly ? '（仅报告）' : ''}:`);
  console.log(`  stale>14天 → 归档: ${archived.length ? archived.join(', ') : '无'}`);
  console.log(`  verified 90天无引用 → 候选(需人工确认): ${unusedCandidates.length ? unusedCandidates.join(', ') : '无'}`);
  console.log(`  （经验条目 ${GOTCHA_ARCHIVE_DAYS} 天 seen 无增长归档：notes 层，本 skeleton 仅提示）`);
  return 0;
}
