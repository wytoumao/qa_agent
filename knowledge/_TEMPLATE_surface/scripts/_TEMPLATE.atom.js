// 原子模板 —— 一个操作 = 一个可跑最小单元。复制、改名、填实现。
// 五契约：① 可命令行独立调起 ② 自解决前置 ③ 动作后回读断言 ④ 结构化输出+退出码 ⑤ 输出携带下游产物。
import { isMain, parseArgs, emit } from '../../shared/lib/atom.js';
import { ensureAuth } from './auth.setup.js';
// 断言优先走 API：跨面调用必须 import 对方 lib（这样 needs 也能被 gate 自动推导出 api 面）。
// import { queryDevice } from '../../api/scripts/lib/device.js';

export const meta = {
  id: 'REPLACE.operation-name',        // <层>.[<模块>.]<名称>；面级两段即可
  surface: 'REPLACE',                  // 本面名
  kind: 'procedure',
  cost: 'REPLACE',                     // 必选 free|costly（留 REPLACE 会被 gate 拒收，逼你二选一）：free=可随全量回归自动真跑；costly=真金白银/不可逆/有配额（如真实上链）→ 回归默认跳过，只在 gate 当场验+真实使用中验证。拿不准填 costly
  needs: [],                           // 勿手写：gate 从 import 图自动写入面集合
  needs_manual: [],                    // 仅填 import 看不见的依赖：CLI 子进程 / 数据前置 / 直连
  staleness: ['REPLACE 前端发版', 'REPLACE 接口变更'],
  source: 'session-REPLACE',
  provides: ['ok'],                    // 输出字段名清单：flow 用 ctx.<step>.<字段> 取，gate 据此校验引用
  // testArgs: { file: '/tmp/fixture.csr' },  // 可选：中段原子(输入靠上游)单独真跑用的代表性输入
};

export async function run(args) {
  const envName = args.env || 'test';
  const ctx = await ensureAuth(envName);            // ② 前置自解决

  // ——— 动作 ———
  // TODO(项目): 在这里执行本操作（点按钮 / 调接口）。占位实现直接成功。
  const changed = { target: args.target || null };

  // ——— 回读断言（③；有这一步它才是测试，不只是自动化）———
  // const state = await queryDevice(envName, args.target);
  // const ok = state.device === null;
  const ok = true;

  // ④⑤ 结构化输出 + 携带下游产物（字段名要与 meta.provides 一致）
  return { ok, target: changed.target, _env: envName, _user: ctx.user };
}

if (isMain(import.meta.url)) {
  run(parseArgs()).then(emit).catch((err) => emit({ ok: false, error: String(err.message || err) }));
}
