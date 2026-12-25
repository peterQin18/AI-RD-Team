# V1.2 研发工作区

使用 Node.js 24、Git 和本机已配置的 Git 身份。只在允许处理项目资料的环境使用。先用虚构仓库试跑。一个仓库共用一个独立工作区，多个独立会话均打开它。不能把工作区放入任何 Git 仓库。旧版只读工作区不升级、不导入。

## 首次初始化

在工具根目录运行，替换为实际路径和存在的本地分支。

```powershell
node --test flow.test.mjs project.test.mjs team.test.mjs
node team.mjs init D:/AI/TeamLocal D:/Projects/Sample
cd D:/AI/TeamLocal
node team.mjs new R1 main "图书收藏"
node team.mjs list
node team.mjs status R1
```

初始化会复制程序和角色，后续更新工具源目录不会自动更新现有工作区。请求编号用大写字母开头，仅大写、数字和连字符。另两个会话分别使用 R2、R3，可指定不同分支。仅使用指定提交的内容，原目录未提交修改不参与。

## 启动持续调度

在生成的研发工作区打开终端执行 `node team.mjs watch`。默认每 5 秒检查一次，显示就绪角色和工作单，自动分配已批准的任务、运行 Gradle、校验报告并准备合并申请。开发、合并和交付分别等待人工确认。

使用公司允许的 Codex CLI 自动委派角色时运行：

```powershell
node team.mjs watch --worker codex
```

其他客户端可接入本地 Node 适配器，使用 `--worker "D:/AI/adapters/worker.mjs"`。适配器从标准输入读取 JSON 工作单。role、stage、sha、cwd、documents、inputs、outputs 和 rules 指定角色、阶段、提交、执行目录及交付要求。执行器应等待真实任务结束后退出，失败返回非零退出码。

- 只处理某一需求用 `node team.mjs watch R1`，执行一轮用 `node team.mjs tick R1`。可用 `--gradle test,assembleDebug` 指定项目构建任务。
- `node team.mjs jobs R1` 查看角色运行记录。中断后先检查已有文件和子进程，确需重派时用 `node team.mjs retry-job R1 工作单key`。
- `node team.mjs recover R1` 核对中断现场。watch 每轮也会核对。已完成且匹配审批的工作树创建和合并会补记状态。合并尚未执行时回到待确认；冲突、分支或提交不一致时保留现场。无法继续的待恢复需求可通过人工确认的 cancel 终止并保留工作树。
- Ctrl+C 停止接收新任务，等待执行器结束。关闭终端或重启电脑后重新运行 watch 即可继续。
- 使用旧版 V1.2 工作区时，先关闭调度终端，从更新后的工具仓库执行 `node team.mjs upgrade D:/AI/TeamLocal`。V1.1 工作区请按上方 init 步骤新建独立工作区。

## 选择工作模式

本流程依赖 Node 和 Git，不绑定模型或客户端。Codex 读取 AGENTS.md，Claude Code 从 CLAUDE.md 进入，其他工具可直接要求读取 TEAM.md。先检查文件访问、终端、独立委派及目录限制能力。遵循宿主的授权限制。无法并行时顺序执行，单会话草案如实标注。独立审查及独立 QA 交给另一会话或人工，无法安排时暂停。不得自审冒充独立验收。

创建格式为 node team.mjs new 编号 本地分支 "需求" 模式。省略模式默认 Full。Lead 可先建议模式，不能擅自降级。status 的 profile 列出实际角色、文档和报告后缀。

|模式|参与角色|开发前准备|提交报告|
|---|---|---|---|
|quick|Lead、FE|summary.md、tasks.json，只允许一个任务|fe|
|standard|增加 TL、QA、Reviewer|Quick 文档加 current-state.md、tech.md、risks.md、cases.md|review、qa|
|full|全部八角色|下方完整规程|review、qa、mentor|
|custom:qa,reviewer|Lead、FE 加指定角色|按 status 的 profile 准备|按 profile 执行|

Custom 可组合 pm、tl、ui、qa、reviewer、mentor。仅分析的单角色请求直接按角色文档输出，不启动开发。包含 PM 时先 confirm。无 PM 时跳过 confirm，将需求和方案一起交给用户 develop 审批。所有开发都保留独立工作目录、范围检查、必要验证和逐任务 merge 审批。summary.md 写清现状、范围、方案、影响与验证计划。无独立 QA 时 FE 报告需提供实际验证证据和简要导读。不可因精简模式跳过工程强制验证。高风险一律 Full，脚本关键词仅作辅助，误报也需另建 Full。模式创建后不可直接修改。

### 对话示例

- 小改动：“新建 R10，基于 main，Quick，将列表标题限制为两行。先给我修改范围和验证计划，等我确认。”
- 大需求：“新建 R11，基于 main，Full。按附件评审收藏中心改造。先核对现有实现、需求漏洞和设计稿，列出阻塞项，等我确认需求。确认后给出技术方案、测试矩阵、任务依赖、文件范围、工期和回退方案。未批准开发前不建 Worktree，不修改源码。每次合并单独申请。”
- 自定义：“新建 R12，基于 main，custom:reviewer，修复列表重复刷新，安排独立代码审查。”

## Full 主会话操作规程

首次提示可用“绑定 R1，按 AGENTS.md 执行需求评审，汇报分支和未决问题后停止”。每次恢复先核对 ID、status、基准 SHA 和实际目录。绑定依靠会话指令，没有平台身份校验。禁止使用旧 flow.mjs。总控会话只运行 list 和 status。

1. 主会话读取 roles/v12/lead.md。真实委派前加载 roles/v12 下对应角色，传入 ID、SHA、上游文件、输出路径、权限和停止条件。核对目标提交的 AGENTS.md 及适用规范。只允许 Lead 更新状态。无法限定开发目录时停止并说明，不模拟完成。所有文档放在 requests/R1 下。禁止推送、上传项目资料或代替用户审批。
2. 并行委派 pm、tl、ui。保留 original.md，提交 review.md、baseline.md、current-state.md、design-review.md。有未决问题先向用户澄清。用户阅读后亲自运行 `node team.mjs confirm R1`。
3. qa 和 tl 并行交付 cases.md、tech.md、risks.md。Lead 交叉检查后完成 INDEX.md、schedule.md、tasks.json。先列前置任务。scope 按仓库相对路径，目录以斜杠结尾，文件精确匹配，不用通配符。示例：

```json
[
  {"id":"A","title":"收藏逻辑","scope":["src/favorites/"],"depends":[]},
  {"id":"B","title":"收藏页面","scope":["src/ui/"],"depends":["A"]}
]
```

4. 用户看完方案亲自运行 `node team.mjs develop R1`。确认后才创建独立集成分支。Lead 对每个就绪任务运行 `node team.mjs start R1 A`，只将返回目录交给该 fe。前置任务合并后才能启动依赖任务。独立任务可并行，单需求最多两个、工作区最多三个未合并任务。使用 build 命令串行构建，同一设备串行使用。不复制签名。
5. FE 仅在任务分支本地提交。reviewer、qa、mentor 分别交付 A-review.md、A-qa.md、A-mentor.md。首行格式为完整任务提交 SHA、空格、PASS、空格、证据摘要，正文附具体依据。导师的 PASS 只表示导读就绪。阻塞或未验证写 BLOCKED。Lead 核实后运行 `node team.mjs submit R1 A`。每次提交或报告变化都需重新审查提交。
6. 用户阅读实际 diff 和导读后亲自运行 `node team.mjs merge R1 A`，只合入本地集成分支。目标变化需重新 submit。全部合入后停在 WAIT_INTEGRATION_TEST。独立执行集成测试和真机验收，记录 release.md。最终合入目标分支及推送由人自行决定和执行。

## 快捷技能

Codex 使用 $rd-full，Claude Code 使用 /rd-full。若客户端未发现技能，直接提供命令名并要求读取 TEAM.md 与 .agents/skills 下对应的 SKILL.md。下列名称不含前缀。不同客户端可用性需在本机验证。

|场景|名称|
|---|---|
|帮助、初始化、环境检查|rd-help、rd-init、rd-check|
|建议模式、轻量、标准、完整、自选、缺陷|rd、rd-quick、rd-standard、rd-full、rd-custom、rd-bug|
|只读分析、审查、导读|rd-analyze、rd-review、rd-mentor|
|进度、继续、变更、合并申请|rd-status、rd-resume、rd-change、rd-merge|

## 常用操作

下表命令均加前缀 `node team.mjs`。在工作区执行，upgrade 和 init 从工具根目录执行。R1、A 和路径为示例。模板位于 templates，必须填写真实内容。不要把示例或空标题作为证据。

|命令|实际作用|
|---|---|
|check|查看 Node、Git、Java、环境变量中的 SDK、ADB 与工程入口|
|upgrade D:/AI/TeamLocal|先停止所有任务，备份已有工具文件后更新 V1.2 工作区，保留任务库和树。旧工作区不会自动升级|
|new AUTO main "列表重复刷新" bug|分配唯一编号。Bug 在 Standard 基础上增加 diagnosis.md|
|bind R1|可选。先在每个终端单独设置 RD_SESSION，使用不同值。设置后 new 自动绑定，后续请求需匹配。环境变量可更改，不代表身份|
|coverage R1|Full 要求 baseline.md 每条以 "- R01 " 开头，cases.md 表格前两列为唯一 TC 编号与 R 编号。检查覆盖关联，不能证明用例有效|
|dispatch R1|为已批准且依赖就绪的任务创建工作树，受并发和 scope 限制。Lead 负责真实委派。每次合并后再次运行|
|pause R1 / resume R1 / cancel R1|暂停、继续或终止后续调度。须先让当前 Agent 停工，不能强制中断其他进程。取消保留工作树|
|change R1 "完整变更后需求" full|新编号关联旧编号，旧任务停用，保留原工作树和记录。重新评审审批。旧改动不自动迁移|
|retry R1 A|归档旧报告并清空提交申请、构建记录，最多三次。保留代码|
|build R1 A test,assembleDebug|从干净的任务提交执行受信任的 Gradle Wrapper，任务名按项目替换。仅运行获准的构建任务|
|build R1 integration test,assembleDebug|在全部任务合并后构建集成提交|
|device 设备序列号 check|独占执行一次 adb get-state，不安装应用，不覆盖外部工具和手动操作|
|finish R1|集成测试后，release.md 按报告格式使用集成 SHA，人工确认交付。不会合入目标分支|
|archive R1|限 FINISHED，人工确认后移除干净且提交匹配的工作树，保留本地分支和资料。发现未跟踪或忽略文件会中止，不会强删|

带 settings.gradle 或 settings.gradle.kts 的项目必须在 submit 和 finish 前取得当前提交的成功构建记录。若设置了 Android SDK 环境变量且项目忽略 local.properties，会在新工作树生成仅含 SDK 路径的文件。构建任务由项目指定，退出码为零不代表执行了测试，QA 需检查实际用例数、失败和跳过情况。锁仅在同一工作区生效。SQLite 资源锁随持有进程退出而释放；旧预览版的文件锁需要先核对现场。

## 限制与恢复

每次审批在独立交互终端核对预览，输入显示的确认码。拒绝仅靠普通命令参数审批。确认码防误操作，不验证用户身份。可控制终端、脚本或数据库的 Agent 仍可绕过，需外部权限隔离。文档摘要和报告格式检查不能证明实际履职。scope 仅检查最终差异，不限制操作系统写入。

status 可查看持久化状态、待恢复操作及分支变化。目标开发分支前移后需要重新评审基线。公司真机安装、操作及验收证据由目标环境提供。多个工作区指向同一工程时各自管理资源锁。
