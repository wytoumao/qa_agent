---
name: extract-knowledge
description: 会话结束时把这次跑通的测试知识（事实/流程/经验）切成原子并落库。当用户说「落库 / 提取知识 / 把这次流程存下来 / 首跑即提取」时触发。
---

# extract-knowledge —— 会话 → 资产（写路径）

把本次会话中跑通的东西，按判据切成原子/flow/事实/经验，产出 **inbox diff**，再过门禁固化。
输出**不是**独立 JSON，而是写进 `inbox/` 的一组文件（新原子脚本 / flow 步骤表 / notes 追加），每条声明 `add` / `update`(取代哪个 id) / `deprecate`。

**动手前必读——先认面**：知识库没有中心清单；每个面的边界写在**该面目录自己的 `SKILL.md` 顶部说明段**里。开始归类前，**遍历 `knowledge/` 下每个面目录、读它 `SKILL.md` 顶部的「面简介 / 什么归这个面」**，据此知道现在有哪些面、各自的边界。再读 `knowledge/domain/notes/` 了解业务语义。

## 第一步：归属四问（每条知识放哪）
1. **属于哪一层？** domain / 哪个面 / flow。答不出 → 留 `inbox/`，标 `TODO: 人工归属`。
2. **能否被执行？** 能 → 流程（走第二步切分，产出脚本）；不能 → 下一问。
3. **客观事实还是主观经验？** 事实 → `notes/facts.md`；经验 → `notes/gotchas.md` 且必须 `attach` 到存在的 id。
4. **新增还是修正？** 修正必须声明取代的 id（续写不新增）。

## 第二步：切分四问（一段可执行流程怎么切成原子）
按序，判据成文、机械执行：
1. **面边界必切**：一个原子不得横跨两个面。对照上面读到的各面说明，把每段归到对应面；**归不进任何现有面、且满足面判据（有独立失效事件 + 独立登录/技术栈）→ 按 `_TEMPLATE_surface/` 新建该面目录，填好它 SKILL.md 顶部的说明段，再放原子**。
2. **切口落在可断言的状态上**：段尾状态要能被查询原子验证；断言不了就向后合并。
3. **对照索引去重**：已有原子覆盖的段 → 引用现有 id，不重写。
4. **太细降 lib，太粗升 flow**：单次点击/选择器 → `lib/`；多原子组合 → 一条 flow 步骤表。

> 切错是可恢复错误，不追求一次切对：太粗被真跑拦、重复被索引拦、切口不对在调试中暴露后重构。

## 第三步：产出物写进 inbox
- 新原子：按 `knowledge/_TEMPLATE_surface/scripts/_TEMPLATE.atom.js` 填，放 `inbox/`。meta 的 `needs` 留空（gate 推导）；**`cost` 必填**（模板里是 `REPLACE` 占位，不改成合法值 gate 会拒收）——`free`=零边际成本可随回归自动真跑，`costly`=真金白银/不可逆/有配额（真实上链等）→ 回归默认跳过、只在 gate 当场验一次。拿不准就填 `costly`（宁可少跑，不烧错钱）。
- 新 flow：按 `knowledge/flows/_TEMPLATE.flow.js` 填步骤表，`args(ctx)` 只引用上游 `provides` 字段。
- 事实/经验：markdown 小节，经验必须 `attach`。
- 涉及新面（如首次出现 db/toolchain）：先按 `_TEMPLATE_surface/` scaffold 该面目录。

## 第四步：过门禁（同步，垃圾不过夜）
```
runner gate inbox/
```
通过 → 移入正库 + 更新 registry + 重生成该面 SKILL.md。失败 → 留 inbox，报错日志喂回本 Skill 重试一轮，再失败等人工。

> 现有旧 JSON 记忆整体降级为 inbox 的首批待处理内容，逐批过门禁消化。
