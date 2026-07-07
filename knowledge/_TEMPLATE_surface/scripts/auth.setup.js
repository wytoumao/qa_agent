// 本面唯一登录实现（模板）。产出 .auth/state.json 供本面原子复用。
// 契约：可独立调起；凭据只从 env 读；产出会话状态（gitignore，含可冒充 cookies，不得入库）。
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain, parseArgs, env, emit } from '../../shared/lib/atom.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const AUTH_DIR = join(HERE, '..', '.auth');
const STATE = join(AUTH_DIR, 'state.json');

// 返回可用会话；缺失/过期则自动登录（前置条件自解决）。
export async function ensureAuth(envName = 'test') {
  if (existsSync(STATE)) {
    const s = JSON.parse(readFileSync(STATE, 'utf8'));
    if (s.expiresAt && s.expiresAt > Date.now()) return s;
  }
  const cfg = JSON.parse(readFileSync(join(HERE, '..', 'config', 'envs.json'), 'utf8'))[envName];
  const user = env(cfg.credentials.userEnv);
  const _password = env(cfg.credentials.passwordEnv);

  // TODO(项目): 用 Playwright / HTTP 真正登录，拿到 cookies/token。
  // 下面是可跑的占位实现，让 skeleton 冒烟通过；接真实系统时替换。
  const state = { user, baseUrl: cfg.baseUrl, token: 'PLACEHOLDER', expiresAt: Date.now() + 3600e3 };
  mkdirSync(AUTH_DIR, { recursive: true });
  writeFileSync(STATE, JSON.stringify(state, null, 2));
  return state;
}

if (isMain(import.meta.url)) {
  const { env: e = 'test' } = parseArgs();
  ensureAuth(e).then((s) => emit({ ok: !!s.user, user: s.user }))
    .catch((err) => emit({ ok: false, error: String(err.message || err) }));
}
