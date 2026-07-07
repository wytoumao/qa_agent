// 纯技术复用：轮询等待，直到条件成立或超时。
// 典型用途——对付「重置后状态有 30s 缓存延迟」这类 gotcha，断言前先轮询。
export async function pollUntil(fn, { timeoutMs = 30000, intervalMs = 1000, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`pollUntil 超时(${timeoutMs}ms): ${label}`);
}
