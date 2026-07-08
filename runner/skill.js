// 重生成一个面的 SKILL.md 路由表——但只刷「操作表」，**保留顶部人写的面说明**。
// 面说明（这个面是什么、什么归它）是提取知识时判断归属的依据，绝不能被覆盖（这是 v1 的 bug）。
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { KNOWLEDGE } from './_util.js';

// 分界线：以上是手写面说明（保留），以下是自动路由表（每次 gate 重刷）。
const MARK = '<!-- ATOMS:AUTO 以下由 runner gate 自动生成，勿手改；以上为面说明，手写保留 -->';

async function readMeta(file) {
  const mod = await import(pathToFileURL(file).href + `?t=${statSync(file).mtimeMs}`);
  return mod.meta;
}

function defaultHeader(face) {
  return [
    `# ${face} 面`,
    '',
    '> **面简介**：TODO — 一句话说明这个面是什么。',
    '> **什么归这个面**：TODO — 提取知识时按这条判断哪些操作应放进本面。',
    '> **登录/技术栈**：TODO。 **失效事件**：TODO（谁发版会打翻它）。',
    '>',
    '> ↑ 本段是这个面的说明；提取时先读各面这段再决定归属。手写，gate 不覆盖。',
  ].join('\n');
}

export async function regenerateSkill(face) {
  const dir = join(KNOWLEDGE, face, 'scripts');
  if (!existsSync(dir)) return;
  const skillPath = join(KNOWLEDGE, face, 'SKILL.md');

  // 保留面说明：取 marker 以上；无 marker 则把已存在的整份当说明保留；都没有则给默认模板。
  let header;
  if (existsSync(skillPath)) {
    const txt = readFileSync(skillPath, 'utf8');
    const i = txt.indexOf(MARK);
    header = (i >= 0 ? txt.slice(0, i) : txt).trimEnd();
  } else {
    header = defaultHeader(face);
  }

  // 收集原子（排除 lib/、auth.setup、_模板）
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

  const rows = ['## 操作路由表', '', '| 操作 id | 调起命令 | provides（输出字段） | cost | staleness 触发 |', '|---|---|---|---|---|'];
  if (!atoms.length) {
    rows.push('| _（暂无原子）_ | | | | |');
  } else {
    for (const { meta, file } of atoms) {
      const cmd = `node knowledge/${face}/scripts/${file} --env=<env> [...]`;
      const cost = meta.cost === 'costly' ? '💰 costly' : 'free';
      rows.push(`| \`${meta.id}\` | \`${cmd}\` | ${(meta.provides || []).join(', ') || '—'} | ${cost} | ${(meta.staleness || []).join(' / ') || '—'} |`);
    }
  }

  writeFileSync(skillPath, `${header}\n\n${MARK}\n\n${rows.join('\n')}\n`);
}
