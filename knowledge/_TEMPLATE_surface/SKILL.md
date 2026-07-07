# <面名> 面 · 路由表（模板）

> 复制本目录 `_TEMPLATE_surface/` 为一个真实面（ops / web / api / app / toolchain / db …）时，本 SKILL.md
> 会在首次 `runner gate` 后被**自动重生成**（依原子 meta 列出 id / 命令 / provides）。手写内容会被覆盖，勿手改。

面 = 有自己的失效事件 + 自己的登录方式/技术栈。三件事在本目录里编码：
- `config/envs.json`：各环境非敏感配置（URL、超时；凭据只写"读哪个环境变量"）。
- `scripts/auth.setup.js`：本面唯一登录实现，产出 `.auth/state.json`（gitignore）。
- `scripts/*.js`：一个操作 = 一个可跑最小单元（原子），契约见 `docs/qa-agent-design.md §4.1`。
