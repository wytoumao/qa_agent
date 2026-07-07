// 依据各原子 meta 自动重生成一个面的 SKILL.md 路由表。
// 编排模式靠「读 SKILL.md 发现可用原子」，故 gate 通过后必须刷新它（design §5.3/§6.2）。
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { KNOWLEDGE } from './_util.js';

async function readMeta(file) {
  const mod = await import(pathToFileURL(file).href + `?t=${statSync(file).mtimeMs}`);
  return mod.meta;
}

export async function regenerateSkill(face) {
  const dir = join(KNOWLEDGE, face, 'scripts');
  if (!existsSync(dir)) return;
  const atoms = [];
  for (const n of readdirSync(dir)) {
    if (!n.endsWith('.js') || n.startsWith('_') || n === 'auth.setup.js') continue;
    const p = join(dir, n);
    if (!statSync(p).isFile()) continue;
    try {
      const meta = await readMeta(p);
      if (meta?.id) atoms.push({ meta, file: n });
    } catch { /* 跳过解析失败 */ }
  }
  atoms.sort((a, b) => a.meta.id.localeCompare(b.meta.id));

  const lines = [];
  lines.push(`# ${face} 面 · 路由表`, '');
  lines.push('> 本文件由 `runner gate` 依原子 meta 自动生成，勿手改。编排/复用时读它来发现可用原子。', '');
  lines.push('| 操作 id | 调起命令 | provides（输出字段） | staleness 触发 |');
  lines.push('|---|---|---|---|');
  if (!atoms.length) {
    lines.push('| _（暂无原子）_ | | | |');
  } else {
    for (const { meta, file } of atoms) {
      const cmd = `node knowledge/${face}/scripts/${file} --env=<env> [...]`;
      lines.push(`| \`${meta.id}\` | \`${cmd}\` | ${(meta.provides || []).join(', ') || '—'} | ${(meta.staleness || []).join(' / ') || '—'} |`);
    }
  }
  lines.push('');
  writeFileSync(join(KNOWLEDGE, face, 'SKILL.md'), lines.join('\n'));
}
