// 摘要：verified/stale/blocked 数量、最老的 verified_at、blocked 根因。
import { REGISTRY, readJSON, parseFlags } from './_util.js';

export async function status() {
  const registry = readJSON(REGISTRY, {});
  const ids = Object.keys(registry);
  if (!ids.length) { console.log('registry 为空。先 `runner gate inbox/` 入库。'); return 0; }

  const by = { verified: [], stale: [], blocked: [], pending: [], archived: [] };
  let oldest = null;
  for (const [id, e] of Object.entries(registry)) {
    (by[e.status] || (by[e.status] = [])).push(id);
    if (e.status === 'verified' && e.verified_at) {
      if (!oldest || e.verified_at < oldest.at) oldest = { id, at: e.verified_at };
    }
  }

  console.log('知识库状态:');
  for (const k of ['verified', 'stale', 'blocked', 'pending', 'archived']) {
    if (by[k]?.length) console.log(`  ${k.padEnd(9)} ${by[k].length}`);
  }
  if (oldest) console.log(`  最老 verified_at: ${oldest.id} @ ${oldest.at}`);
  if (by.stale?.length) console.log(`  stale: ${by.stale.join(', ')}`);
  if (by.blocked?.length) console.log(`  blocked: ${by.blocked.join(', ')}`);
  return 0;
}
