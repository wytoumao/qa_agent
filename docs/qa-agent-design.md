# 测试 Agent 知识库设计方案（v2）

> 目标：把现有的「提取 / 验证（Check）/ 加载」三步 Skill，演进为一套**可执行、可验证、可团队共享、可保鲜**的测试知识资产库。
> 日期：2026-07-07。v1 基于三轮架构讨论收敛；v2 同日增补：原子切分判据与首跑即提取（§5）、flow 步骤表与分步执行（§4.6）、needs 推导校验（§3.1/§6.2）、CLAUDE.md 全文（独立文件 `qa-agent-CLAUDE.md`，建库时置于仓库根）。主要外部依据见文末「来源」。
> **v2.1（2026-07-08）**：回放触发从 nightly cron 改为**手动/事件触发**（否决定时跑：①无人值守撞环境问题产生假红噪音，无人在场处理；②链上等 costly 操作定时空转烧真钱——时间不是知识腐烂的原因，事件才是）；原子 meta 新增 **`cost` 分级**（free/costly，见 §4.1），`runner replay` = 手动一键全量回归、costly 默认跳过；失败阈值口径从「夜」改「次真跑」（§7.2）。

---

## 0. 背景：要解决的四个问题

现状是把会话中提取的知识（含 JS 代码）统一存入 JSON，加载时全量注入上下文。这个形态有四个已被实证的问题：

| 问题 | 证据 |
|---|---|
| 代码存进 JSON 字符串本身就有质量损失 | aider 基准：模型在 JSON 里写代码语法错误显著变多（转义失败），读回执行同样再踩一遍 |
| 不经整理的记忆必然腐烂 | mem0 生产审计：32 天累积 10,134 条记忆，97.8% 是垃圾；「不加选择的记忆存储比没有记忆更差」 |
| 全量加载触发 context rot | Chroma 实测 18 个模型：上下文越长准确率越低；「Lost in the Middle」：中段信息被系统性忽略 |
| 流程知识天生短命 | 测试站改版即失效，且是静默失效，要到使用时才暴露 |

对应的四个设计答案：**代码回归代码文件；写入过门禁；加载改渐进披露；流程知识配可一键触发的回放（手动/事件，不定时）**。

---

## 1. 设计原则

1. **代码即知识**：流程类知识必须可执行（脚本）、可组合（函数/依赖）、可验证（跑一下见死活），绝不以文本形态存进 JSON/markdown。
2. **常驻最小化**：常驻上下文只放索引（对齐 Claude Code 官方 200 行 / 25KB 上限），细节按需读取（渐进披露）。
3. **一切写入过门禁，一切在库可一键回放**：回放=回归测试，同一个东西；触发是**手动/事件**（发版后、想验证时），不做定时跑——环境不稳的假红没人守着处理，costly 操作定时空转烧真钱（v2.1 决策，§7.1）。
4. **修改即重验**：验证状态绑定 commit hash，任何改动（包括续写）自动作废原验证。
5. **淘汰激进、删除保守**：归档（挪目录 + 出索引）不物理删除，git 永久可回溯，因此淘汰错误的代价近乎为零。
6. **秘密与知识分离**：库里只有「凭据从哪个环境变量读」，永远没有凭据本身。
7. **标准成文在库**：原子怎么切、依赖怎么算，判据写进提取 Skill 与 CLAUDE.md、随 git 版本化——标准不活在人的脑子里（不统一），也不活在 AI 的临场品味里（同样不统一）。切错粒度是可恢复错误：跑不起来的被门禁真跑拦住、重复的被索引对照拦住、切口位置不对的在使用中暴露后重构收敛（见 §5 切分四问）。

---

## 2. 知识分类（三类，宁少勿多）

| 类型 | 内容示例 | 存储形态 | 验证方式 | 失效检测 |
|---|---|---|---|---|
| **事实 facts** | 环境地址、账号语义、业务名词、参数含义 | markdown 小节（带 id 与元数据注释） | 可探针的就地验证（URL 可达等），否则标 `verify: manual` | 声明 `staleness` 事件，事件发生时复审 |
| **流程 procedures** | 登录、重置设备、调用工具链 | 可执行 JS 脚本 + lib | **直接执行**（不需要子 Agent） | 手动/事件触发回放，失败即 stale |
| **经验 gotchas** | 「重置后状态有 30s 缓存延迟」「XX 接口偶发 502，重试即可」 | markdown 小节，**必须挂靠到某个操作 id** | 无法自动验真，记 `seen` 观察计数 | 随所属操作一起复审；长期未再确认则归档 |

> 干净子 Agent 验证只留给「无法直接执行」的知识（事实、指导类）；脚本类直接跑，更便宜且确定。

---

## 3. 仓库结构与划分维度

### 3.1 划分规则（针对「一个业务、多个端」的形态）

业务形态：OPS（运营端）、Web（业务前端）、API（后端）、APP，同属一个业务、相互耦合。划分规则是**三层**：

1. **程序性知识按「交互面」分目录**（ops / web / api / app）。
   理由：知识的失效事件按面发生——前端发版打翻选择器，后端发版打翻接口契约，APP 发版打翻控件树；且每个面有自己的登录方式和技术栈（Playwright / HTTP client / Appium）。「面」就是失效域，也是修复域。
2. **业务语义进 `domain/` 共享层**。
   「重置设备意味着什么」「测试账号的业务含义」这类事实跨面共享，放任何一个面下都会导致重复与不一致。domain 层基本只有 markdown，没有脚本。
3. **跨面业务流程进 `flows/` 用例层**。
   「OPS 重置设备 → API 确认状态 → Web/APP 重新绑定」这类流程横跨多个面，它是**组合**，不是任何一个面的私产。耦合在这一层表达，而不是靠合并目录。
   domain 与 flows 同为跨面层但**不合并**，理由是失效域：交互面敢把事实和脚本放同一个目录，是因为二者共享同一失效域（一次发版同时打翻两者）；而 domain（失效慢——业务语义变更才复审，永不自动删）与 flows（失效快——任何底层面发版都可能打翻，发版后/回归时真跑）节奏正相反，混进同一张索引就是把库里最稳的内容和最脆的内容混装。依赖图上二者也是两端而非一类：domain 在底部（被所有层引用的叶子），flows 在顶端（引用所有面的纯消费者）。

耦合的机制化表达（不依赖目录结构）：

- 依赖**推导为主、声明兜底**（生成范式，不是手写范式）：`meta.needs` = 该脚本 import 闭包**触及的面集合（含自身面）**，由 gate 用 es-module-lexer 等工具解析后**自动写入/覆盖**——不手写。它的用途是「发版 → 回放范围映射」与「blocked 传播」，**不是运行顺序**（同面内 auth→操作 的顺序由契约第 2 条「脚本自解决前置」保证）。gate 的**唯一硬失败**：某个 import 落在 `knowledge/` 下无对应顶层目录、无法归面 → 拒收（提示补建该面或修正路径）。手写的 `meta.needs_manual` 只补 import 看不见的依赖：CLI 子进程调用、数据/状态前置（如「设备须先处于已绑定态」）、经批准的直连；若 needs_manual 声明了 import 已覆盖的面 → 冗余告警。粒度停在面级即可：id 级之分只影响 blocked 根因标注精度，不影响回放范围与测试正确性。（手写必然腐烂的实证：本方案 v1 自己就在 §3.1 与 §4.1 写出互相矛盾、漏掉真实 api 依赖的 needs——v2 改推导正为消灭这种腐烂。）
- 回放按依赖拓扑序执行；上游失败时下游标 `blocked` 跳过，而非误标 stale。
- 发版事件映射到回放范围：前端发版 → `replay --surface ops,web`；后端发版 → `replay --surface api` **加上所有依赖 api 面的条目**（依赖面集合 = import 推导 ∪ needs_manual）。

三条补充原则：

- **API 优先**：任何面的用例，其前置准备和结果断言优先走 API（快、稳），UI 操作只保留给「被测的就是这个 UI」的部分。这同时降低跨面用例的脆弱度。
- **多业务扩展预留**：将来若出现第二个业务，再在外面套一层业务目录（或 id 加业务前缀）。现在只有一个业务，不提前建这层（YAGNI）。
- **面清单不是封闭的，且不设中心清单**：面的判定标准 = 有自己的失效事件 + 自己的登录方式/技术栈。数据库直连（失效事件是 schema 迁移，「登录」是连接串）、独立发版的工具平台，满足标准就独立成面，而不是塞进某个面的 lib 里。**每个面的「这个面是什么、什么归它」写在该面 `SKILL.md` 顶部的说明段**（手写；`runner gate` 只重刷下半的操作路由表，不覆盖说明——见 §4.7）。提取知识归类时**先遍历各面读这段**认面，而不是查一个中心清单（中心清单要跨面同步、易腐烂；分散自描述更贴合「面清单不封闭」）。归不进任何现有面又满足判据 → 新建面目录、填它的说明段。

### 3.2 目录树

```
qa-agent/                          # 整个就是一个 git 仓库
├── CLAUDE.md                      # Agent 行为规则，随仓库共享
├── docs/qa-agent-design.md        # 本设计文档（CLAUDE.md 的完整依据）
├── .claude/skills/
│   └── extract-knowledge/         # 提取 Skill（现有三步 Skill 的改造版）
├── knowledge/
│   ├── domain/                    # 业务域共享层：名词、规则、账号语义（markdown 为主）
│   │   └── notes/facts.md, gotchas.md
│   ├── ops/                       # 交互面：运营端
│   │   ├── SKILL.md               # 路由表：面简介 + 操作清单 + 每个操作的命令
│   │   ├── config/envs.json       # 非敏感配置（各环境 URL）
│   │   ├── scripts/
│   │   │   ├── auth.setup.js      # 本面唯一登录实现，产出 .auth/state.json
│   │   │   ├── lib/ops-ui.js      # UI 封装（选择器全部藏在这里）
│   │   │   ├── reset-device.js    # 一个操作 = 一个可跑最小单元
│   │   │   └── query-device.js
│   │   ├── notes/facts.md, gotchas.md   # 仅本面相关的事实与经验
│   │   └── .auth/                 # 会话状态，gitignore
│   ├── web/                       # 交互面：业务 Web 前端（结构同构）
│   ├── api/                       # 交互面：后端（同构；lib 只有 http client 没有 ui）
│   ├── app/                       # 交互面：APP（同构；lib 为 Appium 等）
│   ├── toolchain/                 # 交互面：工具平台（独立发版故独立成面，§3.1；lib = 其 API client，非 ops 的 lib）
│   ├── db/                        # 交互面：数据库直连（失效=schema 迁移，「登录」=连接串；按需建）
│   ├── flows/                     # 跨面用例层
│   │   └── reset-then-rebind.flow.js
│   └── shared/lib/                # 纯技术复用：http、轮询重试、断言工具
├── inbox/                         # 提取产物隔离区（现有 JSON 降级住这里）
├── archive/                       # 淘汰区（不物理删除）
├── registry.json                  # 运行状态台账，只由 runner 写
├── runner/                        # gate.js / replay.js / sweep.js / status.js
├── artifacts/                     # 回放失败的 trace/截图，gitignore
├── .env.example                   # 声明需要哪些秘密变量（不含值）
├── .gitignore                     # .env* / **/.auth/ / node_modules / artifacts/
├── package.json + lock + .nvmrc   # 钉死运行时
├── bootstrap.sh                   # 新人一键初始化
└── ci.yml                         # 手动触发（workflow_dispatch）一键回归；不配 cron（v2.1）
```

每个交互面目录是**同一个模板**（SKILL.md / config / scripts / notes）。这个同构性是给提取器的最大帮助：总结时不发明结构，只往模板格子里填。

---

## 4. 文件格式规范

### 4.1 操作脚本（可跑最小单元）

契约**五条**：**可命令行独立调起；自己解决前置条件；动作后必须回读断言；结构化输出 + 退出码；输出必须携带下游步骤要用的产物**。
第五条是 v1 漏写、但组合链能否成立的关键：像「下载证书 → 签发 → 上传」这种数据管道，若原子只打印 `{ok:true}`，flow 无法把证书路径从上一步传到下一步；产物（文件路径、生成的 id、关键状态值）必须进 JSON 输出（见 §4.6 flow 如何消费）。

> **成本分级 `cost`（v2.1 新增，meta 必填）**：`free` = 零边际成本、可随全量回归自动真跑（查询类、test 环境可重复的操作）；`costly` = 真金白银/不可逆/有外部配额（如真实上链发交易）→ `runner replay` 默认跳过（`--include-costly` 或 `--id` 显式点名才跑，且失败不自动重试），**自动真跑只发生在 gate 当场（入库或修改后重验，人在场）**，其余时间靠真实使用验证。flow 的 cost 不手写，由步骤原子推导（任一 costly → 整条 costly），与 needs 同为生成范式；runner 侧判定一律 **fail-closed**——cost 缺失/非法按 costly 对待，宁可跳过不烧错钱。

> **数据前置 vs auth 前置**（落地时实测补充，回答「中段原子 D 要不要自己把 A→B→C 串起来」）：契约第 2 条「自解决前置」原指 **auth/会话** 前置（缺登录就自动登录），**不指数据前置，更不是要原子自己重跑上游**。「中段转换型原子」（如证书签名，输入是上游产出的证书）拿输入有两条路：**真实运行时**由 flow 的 `args(ctx)` 从上一步产物喂进来；**单独测试时**（gate/replay）由 `meta.testArgs` 给一个代表性 fixture。原子只做**自己这一步**再断言——**绝不为凑输入去重跑 A→B→C**（那样每个原子都退化成全流程，分解就白做了）。串联是 flow 的职责：`runner flow <id>` 才把 A→B→C→D→E 依次跑、逐步传 ctx；`node D.js`（或单独真跑 D）只跑 D + 它的 fixture。

```js
// knowledge/ops/scripts/reset-device.js
export const meta = {
  id: 'ops.reset-device',
  surface: 'ops',
  kind: 'procedure',
  cost: 'free',                           // 真跑代价：free=随全量回归自动真跑；costly=真金白银/不可逆 → 回归默认跳过
  needs: ['ops', 'api'],                  // 面级依赖，gate 从 import 图自动推导写入（勿手改）
  needs_manual: [],                       // 仅填 import 看不见的依赖：CLI 子进程 / 数据前置 / 直连
  staleness: ['OPS 前端发版', '设备模块接口变更'],
  source: 'session-2026-07-07',
  provides: ['ok', 'deviceId', 'state'],  // 输出字段名清单：flow 用 ctx.<step>.<字段> 取产物，gate 据此校验引用
  testArgs: { user: 'TEST_OWNER_UID' },   // 可选：gate/replay 单独真跑时的代表性输入(fixture)
};

import { ensureAuth } from './auth.setup.js';
import { resetDevice } from './lib/ops-ui.js';
import { queryDevice } from '../../api/scripts/lib/device.js';  // 断言走 API 面 → 推导出 needs 含 'api'

const { user, env } = parseArgs();
const ctx = await ensureAuth(env);          // 前置条件自解决（状态缺失/过期则自动登录）
await resetDevice(ctx, user);               // 动作
const state = await queryDevice(env, user); // 回读（API 优先）
const ok = state.device === null;           // 断言 —— 有这一步它才是测试，不只是自动化
console.log(JSON.stringify({ ok, deviceId: user, state })); // 结构化输出携带产物
process.exit(ok ? 0 : 1);
```

### 4.2 事实（notes/facts.md）

```markdown
## ops.env.test <!-- verify: probe:url, verified: 2026-07-07, staleness: 环境迁移 -->
- 测试环境：https://ops-test.internal.example.com
- 测试账号读 `OPS_TEST_USER` / `OPS_TEST_PASSWORD` 环境变量（值不入库）

## domain.term.reset <!-- verify: manual, verified: 2026-07-07 -->
- 「重置设备」= 解绑当前设备并清除设备指纹，用户下次登录需重新绑定
```

### 4.3 经验（notes/gotchas.md）

```markdown
## 重置后状态有缓存延迟 <!-- attach: ops.reset-device, seen: 2, last: 2026-07-07 -->
重置提交后设备状态接口约有 30s 缓存，断言前需轮询等待，否则误报失败。
```

规则：`attach` 必须指向一个存在的操作/主题 id，孤儿经验拒收；再次观察到同一现象时 `seen` +1 并更新 `last`。

### 4.4 registry.json（运行台账）

只由 runner 写入，人和提取器不许手改；随 CI 提交。

```json
{
  "ops.reset-device": {
    "status": "verified",
    "verified_at": "2026-07-07T02:30:00+08:00",
    "verified_commit": "a1b2c3d",
    "consecutive_failures": 0,
    "last_used": "2026-07-05"
  }
}
```

### 4.5 id 命名

`<层>.[<模块>.]<名称>`（模块可选，面级原子无模块时为两段）。层 = **已建面集合 ∪ { domain, flow }**——面清单不封闭（§3.1），`toolchain`、`db` 是满足「独立失效事件 + 独立登录/技术栈」后新增的面示例。示例：`ops.reset-device`（两段）、`api.device.query`（三段）、`domain.term.reset`、`flow.reset-then-rebind`、`toolchain.cert-sign`。

### 4.6 flow（步骤表，不是自由脚本）

flow **不写成一坨自由 JS，写成线性步骤表 + 一个共享 flow-runner**（`shared/lib/flow-runner.js`，全库写一次约百来行）。理由有三：① 让「跑到某步停下 / 从某步续跑」成为所有 flow 的免费能力（分步调试，见下）；② flow 用子进程调原子时 import 分析看不见依赖，步骤表让 needs 退化为「读 steps 列了哪些原子的面」，推导重新变平凡；③ 低自由度结构比自由 JS 更容易让提取器可靠生成（呼应 §3.2「不发明结构，往格子里填」）。

```js
// knowledge/flows/reset-ios.flow.js —— flow 是数据，控制流在 runner 里
export const meta = { id: 'flow.reset-ios', kind: 'flow', source: 'session-2026-07-08' };
export const steps = [
  { id: 'initiate', run: 'ops.reset-initiate' },
  { id: 'approve',  run: 'app.reset-approve' },
  { id: 'upload',   run: 'ops.cert-upload',        args: ctx => ({ file: ctx.initiate.csrPath }) },
  { id: 'sign',     run: 'toolchain.cert-sign',    args: ctx => ({ file: ctx.upload.certPath }) },
  { id: 'publish',  run: 'ops.cert-upload-signed', args: ctx => ({ file: ctx.sign.signedPath }) },
];
// runner 把每步的结构化输出存进 ctx[step.id] 与 artifacts/run-N.json，下一步用 args(ctx) 取产物
```

**分步执行（回答「只想走流程一部分/停在某步 debug」）**：停点粒度 = 原子粒度，所以「停在 APP 审批前」= 跑完 `initiate` 停下、不跑 `approve`；此刻系统天然停在待审批态，再用查询类原子看状态对不对。runner 提供：

```bash
runner flow reset-ios --until initiate     # 跑到该步停，打印各步输出，并回报本次 run 编号 N
runner flow reset-ios --from approve --run 42   # 从 run-42 的断点续跑（重灌 ctx）
runner flow reset-ios --dry-run            # 只打印将执行的步骤与依赖面，不真跑
# <id> 裸名(reset-ios)或全名(flow.reset-ios)均可；--until 回报的 N 直接接给 --from … --run N
```

`--from` 能续跑，正是靠契约第五条（输出携带产物）——没有它 `--from sign` 不知道证书在哪。两个边界：① 停在中间态会把测试账号留在脏状态 → 配一个「恢复已知状态」的清理原子，且账号必须按人隔离（§8）；② 服务端计时器（审批单 N 分钟过期）会让长时间 debug 后的续跑失效，这类知识挂成对应原子的 gotcha。

> 同一份 flow 有两种消费方式：**CI 无人值守**时整条确定性回放；**人在场调试**时既可用上面的 flag，也可以直接让 agent 读步骤表、驱动原子跑到任意前缀、任意插入查询原子——flag 是不想跟 agent 说话时的兜底。

### 4.7 SKILL.md（面说明 + 自动路由表）

每个面目录一个 `SKILL.md`，**分上下两半，以一行 marker 分界**：

- **上半：面说明（手写，gate 永不覆盖）**——面简介、**什么归这个面**、登录/技术栈、失效事件。这是提取知识时判断归属的依据，也是「面清单不设中心文件」的落点：面的边界分散写在各面自己这里。
- **下半：操作路由表（gate 依原子 meta 自动重生成）**——列本面每个原子的 id / 调起命令 / provides / staleness，供编排时发现可用原子。

```markdown
# ops 面
> **面简介**：运营后台。 **什么归这个面**：运营在后台的操作（用户管理、审批…）。
> **登录/技术栈**：ETH 钱包签名+ddddocr / Playwright。 **失效事件**：OPS 前端发版。
<!-- ATOMS:AUTO 以下由 runner gate 自动生成，勿手改；以上为面说明，手写保留 -->
## 操作路由表
| 操作 id | 调起命令 | provides | staleness |
| ... 自动生成 ... |
```

> v1 的 bug：gate 曾把整份 SKILL.md 覆盖成纯路由表，擦掉面说明——那样提取器就无从「读各面说明认面」。v2 修正：gate 只重刷 marker 以下。

提取器（现有 Skill 改造）输入 = 会话内容 + **现有库的索引与相关条目**；输出不是独立 JSON，而是一组 diff 操作：`add` / `update`（必须声明取代哪个 id）/ `deprecate`。

### 5.1 归属四问（这条知识放哪）

固定四问决策树（写进提取 prompt）：

1. **属于哪一层？**（domain / 哪个面 / flow；答不出 → 留 inbox 待人工归属）
2. **能否被执行？**（能 → 流程，产出是脚本 diff，继续走 §5.2 切分；不能 → 下一问）
3. **客观事实还是主观经验？**（事实 → facts.md；经验 → gotchas.md 且必须 attach）
4. **新增还是修正？**（修正必须声明取代的 id——即「续写不新增」规则的形式化）

### 5.2 切分四问（一段可执行流程怎么切成原子）——由 AI 执行，判据成文在此

「在哪里下刀」不能靠人的品味（标准不统一、不可维护），也不能靠 AI 的临场品味（同样不统一）——判据必须成文进提取 prompt，让每个 session 的 AI 执行**同一份**标准。切分按序回答：

1. **面边界必切**：一个原子的动作不得横跨两个交互面（面 = 失效域 = 修复域，跨面脚本坏了无法归因）。**先遍历各面目录、读各面 `SKILL.md` 顶部说明段认面**（§4.7；没有中心清单），再按「这段操作发生在哪个系统上」把整条流程切成 N 段；归不进任何现有面又满足面判据 → 新建面并填其说明段。例：OPS 发起 → APP 授权 → OPS 传证书 → 工具链签名 → OPS 上传，恰好五段因为每段落在一个面上。
2. **切口必须落在可断言的状态上**：每段结尾的系统状态要能被查询原子验证（「待审批」能查、「已签发」能查）；若某切口后的状态无法断言，向后合并到能断言为止。这继承契约「回读断言」，也保证 §4.6 停出来的都是有业务意义的状态。
3. **对照索引去重**：切出的段落若已有原子覆盖（如「证书签发」被多条流程共用），必须引用现有 id，不重写。提取器输入本就含现有库索引，这一步是机械比对。
4. **小于「一个动作 + 一个断言」的降级为 lib**：单次点击、单个选择器没有独立断言价值 → 收进 `lib/`（选择器/技术细节的泄压阀）；反过来，多个原子的业务组合升级为 flow（§4.6）。原子层只需回答「边界在哪」，太细太粗两头都有出口。

**切错粒度是可恢复错误，所以不要求 AI 一次切对**：太粗跑不起来/断言不了 → §6.2 真跑门禁当场拦；切出重复 → 索引冲突检测拦；切口位置不对（门禁查不出）→ 在使用/调试中暴露（想停的位置不是原子边界，就是该拆这个原子的信号），拆完重新过门禁。粒度是**用出来、重构收敛**的，不是一次设计对的；registry + 回放保证每次重构可验证。人的角色：不划分，只审阅 AI 按判据切出的 diff 合不合业务直觉（对齐 §9）。

### 5.3 首跑即提取（会话→资产的触发入口）

当一个新任务来、`flows/` 无现成流程时，agent 进入**编排模式**：读 domain + 各面 SKILL.md → 规划 → 逐原子执行并逐步断言，跑通任务。这次成功编排**本身就是提取素材**：会话结束经特殊触发入口（提取 Skill 最后一步），agent 按 §5.2 把这次编排切成原子 + 一条 flow 步骤表，进 `inbox/` 过门禁固化。门禁通过时**自动把新原子登记进对应面的 SKILL.md 路由表**（否则 §5.3 靠「读 SKILL.md 发现原子」的下一次编排看不见它）；若切分涉及尚不存在的面（如首次出现 `db`/`toolchain`），先按交互面同构模板 scaffold 该面目录再入库。于是「完成任务的那次会话」与「知识提取的来源」是同一个东西——场景库随任务自然生长，人从头到尾没教过任何单一场景，只审过。这正是 §0「把会话中提取的知识落库复用」诉求的落地形态。

提取产物一律先进 `inbox/`，过门禁才入正库。现有的 JSON 文件不废弃，整体降级为 inbox 的首批待处理内容。

---

## 6. 门禁与生命周期

### 6.1 状态机

```
            门禁通过                回放连续失败×2 / 失效事件触发
 pending ──────────▶ verified ────────────────────────▶ stale
    │                   │                                 │
    │门禁失败            │90 天无引用（先进报告，          │修复后重新过门禁 ──▶ verified
    ▼                   ▼  人工确认或下轮自动归档）        │stale 满 14 天未修
 留在 inbox          archived ◀───────────────────────────┘
 （带失败日志）       （挪目录 + 出索引；git 永久可回溯）
```

铁律：**任何修改（含续写）把条目打回 pending 重新过门禁**。实现：验证状态绑定 commit hash，文件一变 hash 对不上，registry 自动视为未验证。

### 6.2 入库门禁检查清单（`runner gate inbox/`）

| 类型 | 检查项 | 不通过的处理 |
|---|---|---|
| 流程脚本（原子） | ① lint/parse；② meta 完备（id/surface/kind/**cost（取值须为 free\|costly）**/staleness/source/provides；`needs` 由 ③ 自动写入，不计入完备检查）；③ **needs 推导**：从 import 图算出面集合自动写入 `needs`；**仅当某 import 无法归入任一已知面 → 拒收**；needs_manual 声明了 import 已覆盖的面 → 告警；④ **真跑一次**（test 环境，exit 0 **且最后一行结构化输出为 `{ok:true}`**——这是「断言过」的机械定义，忘写 emit/提前退出的脚本不算过；中段原子用 `meta.testArgs` 注入代表性输入；costly 原子的自动真跑只发生在 gate 当场）；⑤ 秘密扫描：硬编码凭据即拒（只许 `process.env`），可加 host 白名单扫描兜底违纪直连；⑥ 通过后依 meta **自动重生成该面 SKILL.md 路由表**（登记 id / 调起命令 / provides / cost，供未来编排发现）；⑦ 可选：连跑两次都过（防留脏状态） | 留 inbox，报错日志喂回提取器重试一轮，再失败等人工 |
| flow（步骤表） | ① lint/parse；② meta 完备（id/kind/source；**显式免 surface/staleness/cost**）；③ needs 由 `steps` 列出的原子所属面**推导**（非 import），cost 由步骤原子推导（任一 costly → costly）写入 registry；每个 `run` 的 id 必须存在，`args(ctx)` 引用的字段必须在上游原子的 `provides` 内，否则拒收（防跨会话写错字段名）；④ **真跑一次**：`runner flow <id>` 整条回放 exit 0 | 同上 |
| 事实 | ① 格式与元数据完备；② 冲突检测：同 id 已存在且矛盾而未声明取代 → 拒回；声明取代则校验被取代条目存在；③ 可探针的就地验证，否则标 `verify: manual` 入库并在索引带未验证标记 | 拒回提取器补声明 |
| 经验 | ① attach 指向存在的 id，孤儿拒收；② 带来源 session 与观察日期；③ 不验真，入库即 `seen: 1` | 拒回 |

秘密扫描在库上 Git 共享后为**必选项**。

### 6.3 runner 命令

| 命令 | 职责 |
|---|---|
| `runner gate <inbox/路径>` | 入库门禁；通过则移入正库 + 更新 registry + git commit |
| `runner replay [--surface ops] [--id x] [--only-stale] [--include-costly]` | **手动一键全量回归**：回放流程与用例，按 `needs` 拓扑序；costly 条目默认跳过（`--include-costly` 强制、`--id` 显式点名放行）；更新 verified_at 或 consecutive_failures；结果落 `artifacts/replay-latest.json` |
| `runner flow <id> [--until step] [--from step --run N] [--dry-run]` | 分步执行 flow（§4.6）：整条回放 / 跑到某步停 / 断点续跑 / 干跑；每步产物存 `artifacts/run-N.json` |
| `runner sweep [--report]` | 淘汰扫描：按阈值 stale→archived、无引用→候选报告 |
| `runner status` | 摘要：verified/stale 数量、最老的 verified_at、blocked 根因 |

降噪关键：回放按拓扑序，**上游失败则下游标 `blocked` 跳过**——登录一挂不该二十个脚本全红，报告只给一个根因。

---

## 7. 自动化时机与淘汰阈值

### 7.1 时机（v2.1：全部手动/事件触发，不配定时任务）

| 时机 | 命令 | 目的 |
|---|---|---|
| 提取完成时（提取 Skill 最后一步，同步） | `runner gate inbox/` | 写入即验，垃圾不过夜（costly 原子唯一的自动真跑就在这里） |
| **被测端发版后**（webhook 或手动，人在场） | `runner replay --surface X`（含依赖传播） | 最有价值的触发器：改版当天发现失效，红了当场修 |
| 想整体验证时（手动一键） | `runner replay` | 全量回归：free 原子+flow 全部真跑，costly 跳过并列出 |
| Agent 用某条 **free** 知识前，若 verified_at > 7 天 | `runner replay --id <id>` | 防「上次验证已久远、其间早发过版」；costly 条目不做用前重放（用即是验） |
| 需要清理台账时（手动，或 CI 里勾选） | `runner sweep` | 淘汰归档 |

**为什么不做定时跑（nightly cron，v2.1 决策）**：①无人值守撞环境问题产生假红噪音，凌晨没人在场处理，告警疲劳会让报告失去信号价值；②costly 原子（真实上链发交易等）每夜空转烧真钱。第一性原理：**时间不是知识腐烂的原因，事件才是**——打翻原子的是「发版了」而不是「过了一夜」；发版事件可观测，事件触发在成本与信号上都优于时间轮询。定时跑本是「观测不到事件时的退化代理」，此处不需要。

### 7.2 阈值（默认值，可调）

- 单次回放失败 → 原地重试 1 次（排除环境抖动），重试仍失败才计 1 次失败；**costly 原子不自动重试**（失败即失败，不烧第二遍）。
- **连续 2 次真跑失败 → stale 并通知**（v2.1 口径：计数单位是**次真跑**——无论手动回归、事件触发还是使用中失败，不再按「夜」计；与 §6.1 状态机「×2」同口径）。
- **stale 满 14 天未修 → archived**（由手动 `sweep` 运行时评估）。
- verified 但 **90 天无任何用例/任务引用 → 淘汰候选报告**（事实类只归档、永不自动删）。
- 经验条目 **180 天 seen 无增长 → archived**。
- 一切淘汰 = 挪 `archive/` + 出索引，不物理删除。

---

## 8. 团队共享与环境无关

纪律一句话：**代码与非敏感配置提交，秘密与派生状态永不提交**。

| 层 | 内容 | 是否提交 |
|---|---|---|
| 代码与结构 | scripts / flows / notes / SKILL.md / runner / CLAUDE.md / 提取 Skill | ✅ |
| 非敏感配置 | 各环境 URL、超时参数（config/envs.json） | ✅ |
| 秘密与派生状态 | 账号密码、token、`.auth/` 会话文件、artifacts | ❌（.env + gitignore） |

环境无关的三个钉子：`package-lock.json` + `.nvmrc` 钉死运行时；脚本禁绝对路径；`bootstrap.sh` 负责全部初始化（`npm ci` → `npx playwright install` → 检查 `.env` 缺项并提示 → 跑 auth 冒烟）。

新人上手 = 四步：clone → `./bootstrap.sh` → 填 `.env` → 冒烟变绿。之后打开 Claude Code 即拥有相同的 Agent（CLAUDE.md 与 Skill 随仓库走）。

两个诚实的边界：

1. 内网系统的可达性（VPN 等）仓库解决不了，写进 README 前置条件。
2. 会改服务端状态的操作（如重置设备）多人共用一个测试账号会互相踩——测试账号必须走每人自己的 `.env`（Playwright 官方同样建议按人/worker 隔离账号）。`.auth/` 含可冒充账号的 cookies，官方明确警告不得入库。

---

## 9. 失效自动修复闭环（通往「自主测试 Agent」）

回放失败不止于标 stale：

1. lib 中开启 Playwright trace，失败自动留证据于 `artifacts/`。
2. 自动开修复任务：Agent 拿报错 + trace + 页面现状改脚本。
3. 修复产物重新过门禁（真跑）。
4. 产出 git diff 交人工审阅合入。

至此人的角色从「维护测试」变为「审阅 Agent 的维护提案」；这套资产是自愈的，也就是「能协作、能自主完成测试的个人 Agent」的具体形态：**Agent 的记忆库与团队的测试资产库是同一份东西，Agent 是它的维护者**。

---

## 10. 落地路线

**第一周（最小闭环）**：只建 `ops/` 与 `api/` 两个面 + `runner gate/replay` 两个命令。内容：`ops.auth` + `ops.reset-device` + `api.device.query` + 一条 `flow.reset-then-rebind`。目标是把 pending → verified → stale → 修复 → verified 真实走一遍。

**第二步**：提取 Skill 改造为 diff 式输出 + 四问决策树；现有 JSON 倒进 inbox 逐批过门禁消化。

**第三步**：接手动触发的 CI（workflow_dispatch 一键回归 + IM 通知；**不配 cron**），补 `web/`、`app/` 面。

**第四步**：发版 webhook 触发回放；失效自动修复闭环。

---

## 11. 主要来源

| 来源 | 日期 | URL |
|---|---|---|
| Claude Code 官方文档：How Claude remembers your project（索引 + 主题文件、200 行/25KB 上限） | 检索于 2026-07-07 | https://code.claude.com/docs/en/memory |
| Anthropic Engineering：Agent Skills（渐进披露；脚本执行不进上下文） | 2025-10-16 | https://www.anthropic.com/engineering/equipping-agents-for-the-real-world-with-agent-skills |
| Claude Platform：Skill authoring best practices（低自由度脚本；反模式） | 检索于 2026-07-07 | https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices |
| Anthropic Engineering：Effective context engineering（context rot；最小高信号 token 集） | 2025-09-29 | https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents |
| Playwright 官方：Authentication（storageState；.auth 不入库；账号隔离） | 检索于 2026-07-07 | https://playwright.dev/docs/auth |
| Voyager（技能库 = 验证后入库的可执行代码；去掉自验证 −73%） | 2023-05-25 | https://arxiv.org/abs/2305.16291 |
| CoALA（记忆分型：semantic/episodic/procedural；程序性写入风险最高） | 2023-09-05 | https://arxiv.org/abs/2309.02427 |
| Lost in the Middle（长上下文中段信息被忽略） | 2023-07-06 | https://arxiv.org/abs/2307.03172 |
| Chroma Research：Context Rot（18 模型；全量历史输给聚焦摘录） | 2025-07-14 | https://www.trychroma.com/research/context-rot |
| aider：LLMs are bad at returning code in JSON | 2024-08-14 | https://aider.chat/2024/08/14/code-in-json.html |
| mem0 issue #4573（生产记忆审计 97.8% 垃圾） | 2026-03-27 | https://github.com/mem0ai/mem0/issues/4573 |
| Agent Workflow Memory（蒸馏可复用 workflow，相对提升 24.6%/51.1%） | 2024-09-11 | https://arxiv.org/abs/2409.07429 |
| Currents：Playwright tests that survive UI refactors（选择器分层：role > label > testid > text） | 2026-05-04 | https://currents.dev/posts/designing-playwright-tests-that-survive-ui-refactors |
