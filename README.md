# AI-RD-Team

**[V1.2 使用指南](TEAM.md)** · 多需求、八角色、审批和独立 Worktree。支持 16 个快捷技能。两个版本使用独立工作区。

新用户先阅读 [初始化与模式选择](TEAM.md#首次初始化)。从工具目录运行 `node --test flow.test.mjs project.test.mjs team.test.mjs`，通过后再创建工作区。

在生成的工作区运行 `node team.mjs watch` 启动持续调度和中断恢复。使用公司允许的 Codex CLI 时，可指定 `--worker codex` 自动委派角色。参见[调度与恢复](TEAM.md#启动持续调度)和[验收复核记录](REVIEW-v1.2.md)。

## V1.1 兼容流程

在 Codex、Claude Code、DSH 等工具中用一个主会话协调产品、测试、技术负责人、UI 和前端五个角色。适合从一个 Android 页面开始试运行。

## 快速开始

1. 安装 Node.js（已用 24 版验证），在 DSH 中把仓库根目录添加为工作区。
2. 在根目录运行 `node --test flow.test.mjs`。测试使用临时目录，不会改变已有任务。
3. 在该工作区新建会话，输入下面的示例。

> 读取 AGENTS.md，启动研发团队。为 Android App 增加优惠券中心，支持查看、领取和使用。请委派产品经理分析需求，提交 PRD 草案后停在确认环节，暂不修改业务代码。

检查实际委派记录和 `tasks/REQ-001/v1/PRD.md`。确认需求后提供目标工程、Pixso 文件和后端接口文档。需要恢复时，在同一工作区输入“继续 REQ-001，先汇报当前进度和阻塞项”。

## 研发团队组织架构

用户只需与 主会话沟通。Lead 查看 `flow.mjs` 返回的 `ready`，委派独立子智能体，核对产物后逐项更新状态。只有 FE 可以修改业务源码，QA 独立验收。

```mermaid
flowchart TD
  U["用户 · 提出需求、确认范围、处理例外"] <--> L["Lead · 主会话"]
  L --> PM["产品经理 PM<br/>需求与待确认项"]
  L --> TL["技术负责人 TL<br/>方案、契约与审查"]
  L --> QA["测试工程师 QA<br/>用例、模拟数据与验收"]
  L --> UI["设计师 UI<br/>Pixso 与设计规格"]
  L --> FE["Android 工程师 FE<br/>测试、开发与联调"]
```

## 多角色协作时序

以需求分析到排期为例。Lead 派发任务时附上需求编号、版本、角色说明、上游文件和可写目录。QA 和 TL 使用同一版已确认的需求，分别提交成果，无需用户转发。

```mermaid
sequenceDiagram
  actor U as 用户
  participant L as Lead
  participant P as PM
  participant Q as QA
  participant T as TL
  U->>L: 提交原始需求
  L->>P: 委派需求分析，提供 requirement.md
  P-->>L: PRD.md 和待确认项
  L-->>U: 提交草案，等待确认
  opt 需要澄清
    U->>L: 补充业务规则
    L->>P: 更新需求
    P-->>L: 修订后的 PRD.md
    L-->>U: 请确认修订稿
  end
  U->>L: 明确确认当前版本
  L->>L: 记录 decisions.md，完成 estimate.md
  par 测试设计
    L->>Q: 根据已确认需求和初排设计用例
    Q-->>L: cases.md
  and 技术设计
    L->>T: 根据已确认需求和初排设计方案
    T-->>L: tech.md 和 contract.json
  end
  L->>L: 核对版本、需求覆盖和接口约定
  L-->>U: 汇报 schedule.md、依赖与风险
```

## 从需求到交付

下图展示 16 个阶段的依赖。**V1.1 公司只读工作区到正式排期即停止**。后半段展示完整流程的设计，实际构建、联调和真机验收仍需在目标环境验证。

```mermaid
flowchart TD
  P["01 PM · 需求分析"] --> H["02 用户 · 确认需求"]
  H --> E["03 Lead · 初步估时"]
  E --> Q["04 QA · 测试用例"]
  E --> T["05 TL · 技术方案与接口契约"]
  Q --> S["06 Lead · 交叉评审与正式排期"]
  T --> S
  S -->|只读工作区| Stop(["分析完成"])
  S -->|完整流程| R["07 FE · 编写失败测试"]
  S -->|完整流程| M["08 QA · 准备模拟数据"]
  S -->|完整流程| D["09 UI · 设计页面"]
  R --> L["10 FE · 实现逻辑并跑通单测"]
  M --> L
  L --> I["11 FE · 页面集成"]
  D --> I
  I --> C["12 TL · 代码审查"]
  C --> V["13 QA · 独立验收"]
  V --> A["14 FE · 真实接口联调"]
  A --> G["15 QA · 回归测试"]
  G --> F["16 Lead · 生成提测报告"]
```

逻辑开发只等失败测试和模拟数据，页面集成还要等设计完成。Lead 生成提测报告后交给用户，禁止自动推送代码或对外发送。

## 异常处理与恢复

```mermaid
flowchart TD
  X{"发生了什么？"}
  X -->|需求变更| C["change · 保存完整新需求并创建新版本"]
  C --> P["PM 重新分析，用户重新确认"]
  X -->|缺少工具或资料| B["block · 记录阻塞原因"]
  X -->|测试或评审失败| R["retry · 指定最早需要修复的阶段"]
  R --> A["归档该阶段及其下游产物，保留独立分支"]
  A --> N{"该阶段已重试三次后仍失败？"}
  N -->|否| S["Lead 查询 status 并派发就绪任务"]
  N -->|是| H["暂停该阶段，用户决定如何处理"]
  B --> W["补齐条件后执行 resume"]
  H -->|允许继续| W
  W --> S
  P --> S
```

例如，设计稿返工时对 `design` 执行 `retry`，页面集成及后续结果随之失效，已完成的逻辑开发仍然保留。若业务规则改变，使用 `change` 创建新版本，旧版本的结果不能提交到新版本。人工确认阶段不能直接重试。

| 位置 | 用途 |
| --- | --- |
| [AGENTS.md](AGENTS.md) | 主会话入口 |
| [调度规则](.agents/skills/rd-team/SKILL.md) | 委派、确认、阻塞和恢复指令 |
| [roles](roles) | 六份角色职责与交付标准 |
| [flow.mjs](flow.mjs) | 16 个阶段的依赖、状态与产物检查 |
| [flow.test.mjs](flow.test.mjs) | 独立运行的流程回归测试 |

## 查看状态与处理异常

运行 `node flow.mjs status REQ-001`，按实际编号替换。ready 列出可启动阶段、角色、前置依赖和文件。只有主会话串行写入状态，子任务可并行产出各自文件。重试会归档受影响的文件，保留独立分支。三次修复后仍失败就暂停。需求变更会创建新版本并重新确认。任务记录默认留在本机，另行备份。

## 验证边界

Node 脚本检查流程依赖和文件，实际委派取决于当前工具的能力和授权。人工确认由主会话根据用户回复记录，脚本不核验身份。流程测试使用模拟产物。真实子智能体调度、Pixso 画稿、Android 构建及后端联调仍需在目标环境验证。未配置工程时可以先做需求分析。

## V1.1 · 公司电脑只读试运行

只迁移通用工具，工作区在目标电脑重新创建。需要 Node.js 24 和 Git，在工具根目录运行。示例路径、分支名替换为公司电脑上的实际值。目标分支须为本地分支，工程根需要 AGENTS.md 及 Gradle settings 文件。不要把公司资料复制到工具仓库。

```sh
node --test flow.test.mjs project.test.mjs
node project.mjs init ../review-workspace "/path/to/android" "your-local-branch"
node project.mjs check ../review-workspace
```

在公司允许的模型和运行环境下，给所用 AI 工具添加新生成的 review-workspace，输入“按 AGENTS.md 启动研发团队，只读分析指定需求。先委派 PM 提交 PRD，等待我确认后由 QA、技术负责人独立评审，完成排期后停止”。未获授权时只使用合成数据。模型上下文、终端和会话记录不受 Git 忽略规则保护。

适配器固定本地 Git 提交，不包括未提交修改。分支移动后需创建新目录复核。只读模式将正式流程限制到 plan，analysisComplete 表示排期结束。脚本不提供操作系统沙箱，需另行限制 AI 工具权限。技能索引只记录路径，未经检查不要运行项目脚本。工作区独立初始化无远端 Git 并忽略全部文件，禁止添加远端或强制跟踪。切勿迁移私有工作区。

若只回顾已有需求，在工作区内写出 PRD.md（条目以“- R01 ”或“- Q01 ”开头）、cases.md（表格行依次为 TC 编号、关联编号、优先级、操作、断言、层级）、tech.md 和 contract.json 后，提交 pm 阶段并运行以下命令。预审不替代人工确认。

```sh
node audit.mjs . REQ-001
node flow.mjs status REQ-001
```
