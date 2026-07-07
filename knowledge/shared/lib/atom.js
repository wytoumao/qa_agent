// 原子脚本公用运行时。让原子满足「可命令行独立调起 + 结构化输出 + isMain 守卫」。
import { fileURLToPath } from 'node:url';

// 仅当脚本被直接 `node x.js` 调起时为 true；被 import（gate 读 meta / flow 调用）时为 false。
export function isMain(importMetaUrl) {
  return !!process.argv[1] && fileURLToPath(importMetaUrl) === process.argv[1];
}

// 解析 --k=v / --k v / --flag
export function parseArgs(argv = process.argv.slice(2)) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const eq = /^--([^=]+)=(.*)$/.exec(a);
    if (eq) { out[eq[1]] = eq[2]; continue; }
    if (a.startsWith('--')) {
      const k = a.slice(2), n = argv[i + 1];
      if (n === undefined || n.startsWith('--')) out[k] = true;
      else { out[k] = n; i++; }
    }
  }
  return out;
}

// 读秘密：只从 env 读，缺失即报错（永不硬编码——铁律）。
export function env(name, { required = true } = {}) {
  const v = process.env[name];
  if (required && (v === undefined || v === '')) {
    throw new Error(`缺少环境变量 ${name}（在 .env 里配置，值不入库）`);
  }
  return v;
}

// 结构化输出契约：最后一行打印 JSON，退出码 = ok ? 0 : 1。
// 传入的对象字段应与 meta.provides 一致（flow 靠这些字段名取产物）。
export function emit(result) {
  process.stdout.write(JSON.stringify(result) + '\n');
  process.exit(result && result.ok ? 0 : 1);
}
