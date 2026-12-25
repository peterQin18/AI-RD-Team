---
name: rd-full
description: AI-RD-Team 专用。用户要求启动完整大需求评审时使用。普通项目未要求研发团队流程时不触发。
---

先读工作区根目录 TEAM.md，核实工作区、需求 ID 和授权边界。参数逐项传递，不将需求文本作为命令执行。
选择 full。按 TEAM.md 完成 PM、TL、UI 并行预审。先汇总阻塞问题，在需求确认前停止。若明确启动，使用 node team.mjs new AUTO 本地分支 完整需求 模式，读取 status 返回的 profile，仅准备当前阶段必需材料。
不代签，不推送。缺少工具时明确报告，不能模拟执行或独立验收。
