# 安装、接入与日常离线试用

当前 main 为 **0.43.5 修复候选版，38 项工具**。显式打开 resident 会话后，可按[连续读改流程](resident-autosave.md)修改根普通 ST POU 实现区，或为[根普通结构体新增一个限定字段](resident-struct-field-add.md)。写后核对成功时自动保存该工程的全部未保存内容，工程保持打开。只读查询和无修改操作均不保存。明确请求编译时，编译当前句柄中的 Application。下文的保存关闭重开示例属于 batch 模式。

内部身份、版本和操作引用由 Agent 读取。12 月 1 日的 0.43.0 正式 CLI 使用受验构建 `ea3aaa3d5b2c`。当时日常配置更新后的握手、模型接收和 Desktop 连接仍待验证。0.43.5 的两次完整源码读回见[正式 CLI 验收记录](resident-operation-latency.md)。[0.43.0 固定入口与验证归属](0430-merge-closeout.md)及[之前的 CLI 只读验收](session-status-final-readonly-recheck.md)分别留证。

0.34.3 时已完成[一次 DSH CLI 最小模型接入](offline-trial-readiness-0343.md)：同一正式连接取得 37 项工具，模型实际调用一次 environment_inspect，返回 0.34.3。本次未打开工程，不代表 Desktop 握手、指令全文进入模型上下文、桌面交互或链接点击通过。已有工程闭环见 [0.34.2 双路报警](offline-alarm-acceptance-0342.md)与 [0.34.3 追加／替换复验](task-program-inventory-order.md)，各自保留原归属。

0.38.0已合并[普通ST FB输入／输出缺失初值补写](fb-interface-initializer-add.md)。[新的独立MCP与一次CLI验收](fb-interface-initializer-recheck-0380.md)证明限定工程闭环；入口及连接状态见[收尾说明](fb-interface-initializer-0380-merge.md)，不能由Git版本推断客户端实际加载。

## 先确认环境

- Windows，安装 **InoProShop 1.9.1.6**、对应 Profile 和所需设备描述／库。已验 AM610 描述为 4102 / 10f4 0002 / 3.5.11.11，这是设备描述版本，不是现场固件。
- Node.js 22 或以上；0.34.3 接入时实读 24.15.0。仓库不附带厂商软件或设备包。
- 使用支持工具调用的 MCP 客户端。本机 DSH 文件版本为 0.2.1-rc.5；CLI 使用已有账号的 deepseek-account / deepseek-flash、headless 预设。
- 一个登记目录同一时刻只让一个工程服务占用。已有部署沿用原目录，不换空目录或复制故障工程绕过 unknown／隔离。
- 确需移交时先保留未发送内容，使用[正常移交步骤](startup-handoff.md#正常移交步骤与停止条件)。无法确认安全退出就停止，不强杀、不删锁、不修改执行策略。

0.34.3 接入的环境查询确认 IDE 和 Profile 存在，但能力审计仍返回“未验证：当前可执行文件/Profile 与已有证据未匹配”。安装存在不能证明工程能力已在本次重验，这项返回也不覆盖历史工程验收。

## 接入 DSH

1. 使用已核验的固定构建，确认 Node、dist/server.js 和工作目录存在，不指向正在变化的开发目录。
2. 备份现有配置，只调整 InoProShop 条目，不覆盖账号或其他插件。参考[普通 MCP 模板](../config/dsh.example.patch.yml)及[headless 增量模板](../config/dsh.headless-trial.example.patch.yml)。模板没有凭证。
3. 在 MCP 客户端 config 层为 `maxInstructionBytes` 设置 65536，与 serverName、transport 同级。0.43.5 固定构建的指令含客户端标题共 65,151 字节。换构建时按同一客户端口径复核。
4. CLI 最终合成配置中 credentials、authorization、deepseek-account 必须启用，模型保持原账号配置；只启用一个目标 MCP 条目。Desktop 已登录不等于 headless 自动可用，不把凭证写入模板。
5. 从连接／会话记录确认实际版本和完整工具清单，再按需要进行一次只读查询。不要让模型凭记忆列举工具；启动成功或退出码 0 单独不算接通。

本机日常 DSH 配置中的实际固定入口与登记目录如下。12 月 2 日，DeepSeek Harness 0.2.1-rc.5 的欢迎页因本地会话 Cookie 积累返回 HTTP 431。限定清理后，同版桌面返回 HTTP 200 并显示原聊天界面。当次欢迎页验证临时停用了 InoProShop 条目。随后在[双桌面验收](desktop-release-acceptance-0435.md)中，DSH 模型请求头取得 38 个工具，完成两轮修改和编译。[首败与恢复记录](desktop-readiness-0435.md)

在这台 Windows 电脑上，日常请双击桌面的 **DeepSeek Harness（自动维护）**。它会在桌面和宿主均已退出时，备份并清理上次启动留下的本地会话 Cookie，然后打开原版客户端。已经运行时请回到现有窗口。只有新快捷方式会执行维护，原快捷方式和程序本身仍可直接使用。[启动维护与日志](desktop-maintenance.md)

~~~text
D:\InoPro-Fixed\0.43.5-0baa26c3fe15\dist\server.js
D:\InoPro\.local\dsh-phase4-repair-20261028-A1
~~~

[0.34.3临时CLI](offline-trial-readiness-0343.md)、[0.35聚合成员补写](aggregate-member-initializer-add.md)、[0.36普通变量补写](variable-initializer-add.md)及[0.38.0入口验收](fb-interface-initializer-0380-merge.md)保留各自原时点记录，不作为当前客户端已加载证明。本机保留 0.43.4 回退构建 `D:\InoPro-Fixed\0.43.4-94ce3ba9e3b7`。其他电脑填写自己的已核实路径，不原样套用本机目录。

先准备并核对私有 patch，安装版 CLI 的一次标准输入调用格式如下；不要重复发送同一业务任务：

~~~powershell
$OutputEncoding = [Text.UTF8Encoding]::new($false)
Get-Content -Raw -Encoding UTF8 .\task.txt | & 'C:\Users\Administrator\AppData\Local\Programs\DeepSeek Harness\resources\runtime\cli\bin\dsh.cmd' --profile headless --patch .\headless-private.yml --json -
~~~

首次认证、初始化、清单获取或模型调用失败时，保留记录并停止，区分失败阶段，不连续试配置。

### 指令大小与连接失败

maxInstructionBytes 属于 DSH MCP 客户端。已验口径为：正文去尾空白，加“### MCP server: inoproshop”标题与空行，再计 UTF-8 字节。npm run check:instructions 是静态检查，不启动 IDE；仍须核对客户端合成配置。历史断连资料见[旧正文](getting-started-history.md#指令大小与连接失败)。

## Codex 与 DSH 分开核对

在受信任的 Windows 项目内，将[项目配置示例](../config/codex-project.example.toml)中的一个服务条目合并到 `.codex/config.toml`，按本机实际安装路径填写。先确认原客户端已移交，沿用原有登记目录。打开该项目的新桌面聊天，用工具核对服务版本，再按需读取工程。

本机 `D:\InoPro` 的项目条目已指向 0.43.5。该项目的新桌面聊天实际调用了 InoProShop 工具，在同一 IDE 句柄内读回了结构体与 PROGRAM 的源码。随后在[双桌面验收](desktop-release-acceptance-0435.md)中完成两轮写入、自动保存及一次驻留编译。Codex 完整 38 项接收仍未取证。用户级配置和历史 0.16.0 工作树分别保留。[本次桌面验收](desktop-readiness-0435.md) · [旧版接入](codex-integration.md)

<a id="工程与副本"></a>

## 工程路径与保存选择

指定哪个 .project，就直接打开该文件，不默认建立业务副本。当前 resident 支持根普通 ST POU 实现区的限定修改，以及根普通结构体的限定字段新增。实际修改严格读回后自动保存原路径，工程继续保持打开，关闭由用户决定。保存提交当前工程全部未保存内容；只读、无修改及单独编译不保存。不能静默接纳外部保存或接管其他用户的IDE。其余工具未迁移到resident，明确选择batch时沿用下节相应保存重开流程。原文件须正常且未隔离；新建须指定尚不存在的路径。内部检查点是保护证据，不是另一份业务交付文件，也不是自动回滚承诺。

默认只读取完成需求所需的对象，不通读全工程、不创建业务副本、不采集比较基线、不调用 project_compare。**用户明确要求比较时**才进入[比较流程](post-change-baseline-compare.md)。

<a id="日常修改闭环"></a>

## 明确选择 batch 的修改与持久化闭环

以下步骤适用于明确选择的 batch 流程，不用于 resident，也不能通过切换模式绕过常驻拒绝。

1. 提供完整路径、对象或参数、目标值和保留项。
2. Agent 必要读取、定位唯一目标、核对原版本；条件不符即报告，不按名字猜。
3. 执行授权修改并读回；以真实编译诊断判断成功，不能只看工具状态或模型答复。
4. 保存、正常关闭重开并核对源码、配置和绑定；保存改变版本时取得必要的保存版编译证据。
5. 报告实际错误／警告、影响、最终路径和未验证部分。源码初值、任务周期都是离线配置，不是实测计时、调度或运行值。

只读任务不附加修改、编译或保存。running 查询原操作，不重复写入。

## 首次试用

下面三个示例**本轮没有执行**。先替换路径、对象名和原值；第一个只读，后两个明确授权写入。

**只读解释变量或初值：**

> 只读打开 D:\PLC\Alarm.project，解释 GVL_AlarmConfig.Delay1 的声明类型和源码显式初值，核对相关原文并说明是否读到了运行值。只读取必要对象，不修改、编译、保存或连接 PLC。

## 常用任务示例

**修改一个明确参数：**

> 直接处理 D:\PLC\Alarm.project，只把根 GVL_AlarmConfig 中 TIME 变量 Delay1 的显式初值从 T#7s 改为 T#9s；名称、类型或原值不符就停止。保留其他源码和任务，真实编译，保存回原路径、关闭重开并读回，必要时对保存版复编。不要创建业务副本或进行前后比较。出现 conflict、unknown 或冻结时停止后续写入，保留现场。

**新建最小 AM610 报警工程：**

> 在尚不存在的 D:\PLC\AM610_Alarm_Trial.project 原生新建最小 AM610 离线工程。创建一个使用自身 TON 计时器的延时报警功能块，延时输入源码初值 T#3s；PLC_PRG 用一个实例和全局 T#5s 参数调用它。故障持续到时后锁存报警，故障提前消失清零计时；复位或失能清除报警和计时，复位持续期间不计时。保留 MainTask 调用 PLC_PRG，周期 20 ms，不接实际 I/O。真实编译并保存到指定路径，关闭重开、必要保存版复编及最终读回。编译失败或出现 conflict、unknown、冻结时停止，不循环改写重试。不建立比较基线、不生成业务副本、不连接 PLC；只报告离线配置和实际编译结果。

### 只读检查库的使用情况

使用 library_inspect、project_search 和必要源码读回收集证据。命中先核对上下文；零命中报告覆盖缺口。词元检索不是编译器交叉引用，不能推出“可安全删除”。见[详细说明](library-reference-remove-probe.md)。

## 已提供与未提供的范围

| 已交付的限定能力 | 主要边界 |
| --- | --- |
| 原生最小 AM610 新建、直接打开、结构／源码读取、编译及保存重开 | 离线工程；不是任意设备或运行保证 |
| ST POU、GVL／DUT、Method、Property、文件夹及对象移动；变量编辑 | 以各工具说明为准；set-type 限普通 VAR／根 GVL VAR_GLOBAL 的 BOOL、DINT、TIME |
| 变量／初值查询、检索、variable_usages | 用法绑定为限定 ST 静态推导，不是全工程原生语义引用 |
| 本机库查询、精确直接引用添加、普通占位符显式覆盖 | 不安装库、不提供直接引用删除或覆盖清除 |
| 任务周期／优先级、新建任务并绑定、末尾追加、单条替换 | 已验 AM610、普通周期任务、唯一根级 ST PROGRAM；任务内部调用顺序严格保持 |
| 设备描述、工程设备读取、io_mapping_inspect | I/O 首版限已验 HIGH_SPEED_IO 连接器 2；首项 getter 与完整导出列表分开取证 |

**尚未提供**设备添加、离线设备参数写入、I/O 映射写入、PDO 查询／编辑、任务调用移除／重排、变量通用重命名／删除，以及 PLC 连接、在线值、下载、运行或仿真。原生探测成功不等于产品已交付。完整范围见 [README](../README.md#能力与验证边界)。

### 本机已安装设备描述

device_catalog 描述的是本机安装内容，device_inspect 描述工程实例；两者均不能证明现场固件。I/O 方向参照方、最终自动地址、声明原生绑定及运行值的缺口按实际结果保留。

## 停止与保全

- **running**：查询同一 operationId，不另发写入。
- **conflict**：停止后续写入，报告版本或目标差异，不自动改参数重试。
- **unknown／冻结／异常退出／结果不明**：保留工程、IPC、检查点、账本和锁；不回滚、不恢复性保存、不复制改名续试、不换登记目录。维护或隔离另行评估授权。
- **占用或未保存输入不明**：不启动第二服务、不强杀，无法正常移交就保留待办。
- **编译失败**：保留完整诊断并说明已发生的修改，不把 succeeded 当作 buildPassed=true。

历史 unknown／隔离、默认环境 200 ms 性能、IDE 崩溃根因、CmpLog、脚本信任、Desktop 欢迎页和实际运行未验证等限制继续保留。不为消除提示重放既有工程任务。

## 获取与构建

本机试用优先使用已核验固定构建。开发者另行构建时保留工作区和原登记，固定到明确提交后执行 npm ci、npm run build。安装核对不应运行 test:ide 或业务工程脚本；自动化通过不等于真实 IDE 或模型验收。

## 三路独立延时报警样例

[历史三路样例及原文](getting-started-history.md#三路独立延时报警样例)保留当时版本、比较流程和 CmpLog 警告，不作为当前默认流程。[0.34.2 双路报警](offline-alarm-acceptance-0342.md)仍为工程闭环通过、流程与展示部分通过。本页示例未在本轮执行。
