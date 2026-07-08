# qa-agent

把「会话里教出来的测试知识」沉淀成**可执行、可验证、可团队共享、可一键保鲜**的测试资产库。
**Agent 的记忆库 = 团队的测试资产库 = 同一份东西，Agent 是它的维护者。**

这个仓库有两套东西并排放：

1. **`docs/` —— 概念/原型**：这套系统是什么、为什么这么设计、怎么用。评审从这里看。
2. **落地骨架 —— 通用框架文件**：按设计跑起来后应有的样子。引擎（`runner/`)、执行库（`knowledge/shared/lib/`）、模板、行为规则（`CLAUDE.md`）、配置、CI。**只含与具体业务无关的通用部分**；你自己的原子（真实选择器/URL/接口）留空给你填。

## 目录

```
qa-agent/
├── README.md                       # 本文件
├── CLAUDE.md                       # Agent 常驻行为规则（通用）
├── docs/qa-agent-design.md         # 完整设计方案 v2（概念/原型）
├── .claude/skills/extract-knowledge/  # 提取 Skill：会话 → inbox diff（写路径）
├── runner/                         # 引擎：gate/replay/flow/sweep/status + needs 推导 + SKILL 重生成
├── knowledge/
│   ├── domain/notes/               # 跨面业务语义（markdown，示例条目）
│   ├── _TEMPLATE_surface/          # 交互面同构模板（复制成 ops/web/api/app/toolchain/db…）
│   ├── flows/_TEMPLATE.flow.js     # 跨面 flow 步骤表模板
│   └── shared/lib/                 # 纯技术复用：atom / flow-runner / http / poll / assert
├── inbox/  archive/  artifacts/    # 隔离区 / 淘汰区 / 回放证据
├── registry.json                   # 运行台账（只由 runner 写）
├── package.json .nvmrc .gitignore .env.example
├── bootstrap.sh                    # 新人一键初始化
└── ci.yml                          # 手动触发（workflow_dispatch）一键回归；不配 cron
```

> 当前状态：引擎可运行，`knowledge/` 下只有**模板**、无项目原子（正是"除具体项目外都写好"）。`node runner/index.js status` 现在就能跑。

## 五分钟看懂

1. **代码即知识**：流程写成可执行原子脚本（可跑/可组合/可验证），绝不塞进 JSON 文本。
2. **一切过门禁、随时可一键回归**：`runner gate` 真跑一次才入库；`runner replay` 手动一键全量回归（发版后/想验证时触发，**不做定时跑**；`cost: costly` 的真金白银操作默认跳过）——回放=回归，一次投入两份回报。
3. **原子自动组合成流程**：教会 Agent 切好粒度的原子（判据成文，见 `docs §5.2`），它能自主拼成多步 flow；flow 是步骤表，支持「跑到某步停 / 断点续跑」的分步调试。
4. **会话即资产来源**：跑通新任务后经 `extract-knowledge` 切成原子+flow 落库，场景库随任务生长，人只审 diff。

## 上手

```bash
./bootstrap.sh          # 装依赖、生成 .env、冒烟
# 填 .env 里你自己的测试账号
npm run status          # 看台账

# 加一个面：复制模板，改名，填 config/envs.json 和 auth.setup.js
cp -r knowledge/_TEMPLATE_surface knowledge/ops

# 写原子（照 _TEMPLATE.atom.js），放 inbox/，入库：
npm run gate            # 语法 + meta + needs推导 + 秘密扫描 + 真跑一次
npm run replay          # 回放保鲜
npm run flow reset-ios --until initiate   # 分步调试：跑到某步停
```

## 关键纪律（细节见 CLAUDE.md）

- 秘密只从 `process.env` 读，`.env` / `.auth/` / `artifacts/` 永不入库。
- `registry.json` 和 meta 的 `needs` 由 runner 写，不手改。
- 淘汰 = 挪 `archive/` + 出索引，永不物理删除。
