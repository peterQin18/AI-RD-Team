---
name: rd-team
description: 启动研发团队，处理产品需求、澄清、排期、测试、设计、前端交付、变更和恢复。
---
以下仅用于旧版。含 repo.json 和 team.mjs 的工作区按 TEAM.md 执行，不运行旧版命令。

在工作区根执行 node flow.mjs，若 node 不在 PATH 先加载本机 Node.js 环境。先读 roles/lead.md。新需求用 node flow.mjs new REQ-001 '原始需求'，编号依次递增，不覆盖。参数按字面安全传递。继续用 node flow.mjs status REQ-001。ready 每项依次为阶段、角色、依赖阶段、产物。只在返回的 dir 内保存文档。仅主会话串行更新状态。
1. 对每个 ready 专业角色在获授权且可用时调用当前宿主的子智能体，否则交给独立会话或人工并记录真实来源，提供 roles/角色.md、当前阶段、dir 和上游文档、原始需求与限制。无需让用户手动切换角色。要求子任务返回文件、结果、证据与阻塞。不得递归委派。lead 自己做。核实后 node flow.mjs done REQ-001 pm '子任务标识及证据' 1，最后数字为派发时版本，阶段按实际替换。
2. pm 草案完成即提交 pm，汇总未决事项等待用户。只有明确确认后才能用 node flow.mjs approve REQ-001 approval '用户原话和确认范围' 1。若需补充先由 PM 更新 PRD 再确认。初排 estimate 后并行 cases 和 tech，交叉评审后 plan 正排。red、mock、design 并行，logic 无需等待设计。两路齐备后集成、审查、验收、真实接口、回归。delivery 写 release.md 列分支、变更、负责人、测试证据、风险、回滚。不得自动对外发送。
3. 失败用 retry 替换 done 指向最早需修复的阶段，自动失效下游，三次修复仍失败停下。缺条件用 block 替换 done。解决后 resume，超限需用户决定。需求改变用 node flow.mjs change REQ-001 '合并后的完整需求'，保存历史并重新确认，核对差异后才复用无影响成果。每次检查 status，若无就绪项则报告完成或阻塞。禁止伪造确认、日志、委派或通过。示例与真实任务隔离。
