// flow 模板 —— 跨面用例 = 步骤表，不是自由脚本（控制流在 shared/lib/flow-runner.js）。
// 复制为 <名称>.flow.js。每步 { id, run:'原子id', args: ctx => ({...}) }。
// args(ctx) 只能引用上游原子 provides 声明的字段（gate 会校验）。
export const meta = {
  id: 'flow.REPLACE-name',
  kind: 'flow',
  source: 'session-REPLACE',
  // needs 勿手写：gate 从 steps 列出的原子所属面推导。
};

export const steps = [
  { id: 'step1', run: 'REPLACE.first-atom' },
  { id: 'step2', run: 'REPLACE.second-atom', args: (ctx) => ({ input: ctx.step1.someField }) },
  // 例（重置 iOS）：
  // { id: 'initiate', run: 'ops.reset-initiate' },
  // { id: 'approve',  run: 'app.reset-approve' },
  // { id: 'upload',   run: 'ops.cert-upload',        args: (ctx) => ({ file: ctx.initiate.csrPath }) },
  // { id: 'sign',     run: 'toolchain.cert-sign',    args: (ctx) => ({ file: ctx.upload.certPath }) },
  // { id: 'publish',  run: 'ops.cert-upload-signed', args: (ctx) => ({ file: ctx.sign.signedPath }) },
];
