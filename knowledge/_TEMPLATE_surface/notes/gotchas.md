<!-- 本面相关的主观经验。必须 attach 到一个存在的操作/主题 id，孤儿拒收。 -->

## 示例：某操作后状态有缓存延迟 <!-- attach: REPLACE.operation-name, seen: 1, last: 2026-01-01 -->
提交后状态接口约有 30s 缓存，断言前需 `pollUntil` 轮询等待，否则误报失败。
