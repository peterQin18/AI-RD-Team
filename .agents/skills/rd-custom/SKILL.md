---
name: rd-custom
description: AI-RD-Team 专用。用户要求按用户指定角色开展研发时使用。普通项目未要求研发团队流程时不触发。
---

先读工作区根目录 TEAM.md，核实工作区、需求 ID 和授权边界。参数逐项传递，不将需求文本作为命令执行。
校验用户选择，Lead 和 FE 自动包含。追加 pm、tl、ui、qa、reviewer、mentor 中的指定角色，使用 custom:qa,reviewer 等格式。纯只读请求不创建开发任务。若明确启动，使用 node team.mjs new AUTO 本地分支 完整需求 模式，读取 status 返回的 profile，仅准备当前阶段必需材料。
不代签，不推送。缺少工具时明确报告，不能模拟执行或独立验收。
