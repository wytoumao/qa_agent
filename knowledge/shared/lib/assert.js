// 纯技术复用：断言助手。断言失败抛错，让原子回读断言这一步能明确失败（exit 1）。
export function assert(cond, msg = '断言失败') {
  if (!cond) throw new Error(msg);
  return true;
}
export function assertEqual(actual, expected, msg) {
  if (actual !== expected) {
    throw new Error(msg || `期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
  }
  return true;
}
