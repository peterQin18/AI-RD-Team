---
name: rd-quick
description: AI-RD-Team 专用。用户要求处理单任务低风险小改动时使用。普通项目未要求研发团队流程时不触发。
---

先读工作区根目录 TEAM.md，核实工作区、需求 ID 和授权边界。参数逐项传递，不将需求文本作为命令执行。
选择 quick。仅 Lead 和 FE，写 summary.md 与单任务 tasks.json。需要升级则先说明。若明确启动，使用 node team.mjs new AUTO 本地分支 完整需求 模式，读取 status 返回的 profile，仅准备当前阶段必需材料。
不代签，不推送。缺少工具时明确报告，不能模拟执行或独立验收。
