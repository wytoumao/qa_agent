# <面名> 面

> **面简介**：<一句话——这个面是什么系统>。
> **什么归这个面**：<提取知识时按这条判断哪些操作应放进本面；写具体，如「运营后台里的用户管理/审批操作」>。
> **登录/技术栈**：<ETH 钱包签名 / 账号密码 / token / 连接串；Playwright / HTTP / Appium>。
> **失效事件**：<谁发版会打翻它——填进原子的 meta.staleness>。
>
> ↑ 以上是这个面的**说明**。提取知识时**先遍历各面读这段**，再决定某个操作归哪个面。
> 本段手写，`runner gate` **不会覆盖**；下面的操作路由表由 gate 依原子 meta 自动重生成。

复制 `_TEMPLATE_surface/` 成真实面后，把上面四个 `<...>` 填掉。面内编码三件事：
- `config/envs.json`：各环境非敏感配置（URL、超时；凭据只写"读哪个环境变量"）。
- `scripts/auth.setup.js`：本面唯一登录实现，产出 `.auth/*.json`（gitignore）。
- `scripts/*.js`：一个操作 = 一个可跑最小单元（原子），契约见 `docs/qa-agent-design.md §4.1`。

<!-- ATOMS:AUTO 以下由 runner gate 自动生成，勿手改；以上为面说明，手写保留 -->

（首次 `runner gate` 后，这里出现本面的操作路由表）
