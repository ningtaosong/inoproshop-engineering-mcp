# 变量级编辑：S4a 与 S4b 限定子阶段

0.49.0 候选版将 `set-member-initializer` 扩展到常驻根 GVL。在同一 Application 内分别读回 GVL 和根 STRUCT DUT，结合最新工程、磁盘、常驻版本以及 typeObjectId、expectedTypeHash、expectedOldInitializer，替换已有具名聚合中的一个显式字面值。当前常驻对象读取要求 DUT 全部字段均为可完整解析的普通 BOOL、DINT 或 TIME；类型同名、缺少成员或版本变化时停止。实际修改读回后自动保存一次并保持打开，同值不保存。0.50.0 候选版复用相同的双对象版本检查，支持用 `add-member-initializer` 在完整非空具名聚合的闭括号前补一个直接成员。此动作不传旧值，已显式赋值的成员即使值相同也拒绝。两端补写、自动保存、读回、编译和正常退出已验；MCP 关闭前新增恢复文件，选择不保存的条件未证实。[两端验收与关闭边界](resident-add-member-initializer-0500.md)

0.49.0 实测覆盖同一具名聚合中的 BOOL、DINT 和 TIME 成员。每次只替换指定成员的字面量，结构体声明和其他变量保留。[两端工程验收与收尾](resident-set-member-initializer-0490.md)

0.48.0 的实际工程覆盖普通根 PROGRAM 和根 GVL。两端逐次自动保存并明确编译，各为 0 错误、0 警告。[验收与退出复验记录](resident-variable-set-type-0480.md)

自 0.48.0 起支持在常驻工程中用 `set-type` 同时修改类型与显式字面初值。目标为根普通 ST POU 的 `VAR` 或根 GVL 的 `VAR_GLOBAL`，对象须无子对象，声明块唯一，变量须为已有的 BOOL、DINT 或 TIME 单变量。传入从当前完整声明读到的 `expectedOldType`、`expectedOldInitializer`、版本，以及明确要求的新 `type` 和 `initializer`。服务保留中间的注释、空白和换行，实际修改读回后自动保存一次，使用位置保持原样。同类型同初值不保存，编译须明确请求。

0.47.0 将三种常驻编辑扩展到 Application 根下无子对象的普通 ST FUNCTION_BLOCK。用当前对象读回的版本和显式 `section` 选择已有且唯一的普通 `VAR_INPUT` 或 `VAR_OUTPUT`。限 BOOL、DINT、TIME 单变量。`add` 传新名称、类型和字面初值；`set-initializer` 传当前读出的 `expectedOldInitializer` 和新值；`add-initializer` 只给尚无显式初值的变量补值。同名歧义、目标区缺失或带修饰时停止。实际修改经读回后自动保存全部未保存内容，工程保持打开。[功能块范围与验证](resident-fb-interface-0470.md)

此前 0.46.0 候选版将 `add` 接入常驻模式。例如已有普通 `VAR` 块，可按用户要求新增 `RetryLimit : DINT := 3;`。先读目标对象，用该次读回的对象、工程、磁盘及常驻版本提交 `name`、`type`、`initializer`，省略 `section`。服务从完整声明核对名称冲突与唯一普通块，在原 `END_VAR` 所在行前插入一行，沿用原行尾格式。每次实际新增经读回后自动保存当前工程的全部未保存内容，工程保持打开。重复请求返回原结果，编译须明确请求。

目标限 Application 根下无子对象的普通 ST PROGRAM、FUNCTION、FUNCTION_BLOCK 的 VAR 或根 GVL 的 VAR_GLOBAL。新变量限 BOOL、DINT、TIME 及现有受支持字面量。已有同名、保留字、声明边界不完整、重复或带修饰的目标块均拒绝。在 0.46.0 中，FB 接口区、聚合以及类型修改沿用各自已有的批处理范围。[0.46.0 验证记录](resident-variable-add-0460.md)

0.45.0 候选版将 `add-initializer` 接入常驻工程。它只在 Application 根的无子对象普通 ST POU 的 VAR 或根 GVL 的 VAR_GLOBAL 内，为已有、唯一且没有显式初值的 BOOL、DINT、TIME 单变量补值。服务依据当前完整声明在分号前插入初始化片段，保留原文及实现。已有初值时，即使请求值相同也会拒绝。首次成功自动保存一次，随后用同一 requestId 查询可取得原结果。工程保持打开，编译须明确请求。[候选验证与真实工程结果](resident-add-initializer-0450.md#真实工程结果)

main 的 0.44.0 候选版扩展了驻留工程的 `set-initializer`。在本服务打开的工程中，可修改 Application 根下无子对象的普通 ST PROGRAM、FUNCTION、FUNCTION_BLOCK 的 VAR，或根 GVL 的 VAR_GLOBAL。变量须为唯一单变量声明，已有 BOOL、DINT 或 TIME 显式字面初值。示例：“把 GVL_Edit.Delay 的源码初值从 T#5s 改为 T#8s，保持打开。”

Agent 从 `object_read` 取得对象、声明、内存、工程及磁盘版本。服务用登记的完整快照定位初值，IDE 在当前句柄重新核对版本与原文。两端按原始换行及 UTF-16 位置核对，只替换这一个字面量。读回通过后自动保存当前工程全部未保存内容；同值不保存，重复请求返回原结果，编译须明确请求。写前遇到歧义、修饰声明、缺初值或版本变化即拒绝。写后无法确认时冻结并保留现场。接口区、数组及聚合成员沿用原范围。直接 MCP 与一次 DSH CLI 任务已验证根 PROGRAM 和根 GVL 的保存、读回及同句柄编译；公开安装包仍为 v0.43.5。[验收记录](resident-initializer-0440.md#整合候选的真实验收)

0.43.0 已合入[常驻普通 STRUCT 新增字段](resident-struct-field-add.md)。`add-struct-field` 支持 Application 根下已有普通非空 STRUCT，新增一个无初值的 BOOL、DINT 或 TIME 字段，严格读回后自动保存原路径并保持工程打开。其他限定子项见[路线图](../agent.md#当前路线与范围变更规则)。

已合并的0.38.0候选扩展 add-initializer：显式 section=VAR_INPUT／VAR_OUTPUT 时，仅给普通原生 ST FUNCTION_BLOCK 的唯一完整无修饰声明区补写已有 BOOL／DINT／TIME 单变量的缺失初值。原文及受支持 Method／Property／Get／Set 子树保全；缺证拒绝。旧动作及省略 section 的范围不变。见[设计与原失败](fb-interface-initializer-add.md)及[整合0.37.2后的独立复验](fb-interface-initializer-recheck-0380.md)。限定工程闭环通过；[合并、固定入口与连接](fb-interface-initializer-0380-merge.md)分别核对，不代表S4b全部完成。
## S4b 第三子阶段：基础类型与显式初值同步修改（0.26.0 已合并）

variable_edit 的 set-type 只用于普通 ST PROGRAM／FUNCTION／FUNCTION_BLOCK 的普通 VAR，或 Application 根 GVL 的普通 VAR_GLOBAL 中已存在、唯一的单变量声明。原类型和目标类型均限 BOOL、DINT、TIME；原声明必须已有符合本服务规则的显式字面初值。调用时同时提交目标 type 与 initializer，并用 expectedOldType、expectedOldInitializer 绑定当前原文，外加已有对象哈希、工程 snapshot 与磁盘哈希。用户只需说明工程和需求，内部身份由 Agent 读取。

服务在队列内重读完整声明，确认普通且唯一的目标块、变量、原类型及初值，仅替换类型和初值两个 UTF-16 原文片段。其他声明、注释、空白和实现区保留；同类型同值返回 noOp，不伪造保存证据。新动作拒绝 section 及成员专用参数；旧 add、set-initializer、set-member-initializer 的参数语义不变。VAR_INPUT／VAR_OUTPUT、联合/特殊声明、结构体与聚合成员、数组、函数返回值、Method／Property 内声明和运行值均不在本阶段。

类型修改可能影响调用和表达式。Agent 仅在用户授权范围内按需定位并修改相关使用位置，词元检索不等于语义交叉引用；真实编译失败时报告已写入内容与诊断，不自动回滚或扩大需求。默认不采集工程比较基线；编译、保存关闭重开、必要复编和目标读回仍按日常流程执行。源码初值不是运行观测值。此前 0.25.0 的正向验收不属于本候选的真实工程验证。

本候选源码提交 `2c43088f34aef8bc0379d2742d4295262255c21f` 完成构建、类型检查、受影响定向 34/34 和最终完整回归 399/399。首次完整回归 398/399 的唯一失败来自运行中仍加载旧编译产物；重建同一提交后重新执行完整回归通过，首败单列保留。独立真实 MCP 在原登记目录使用独立工程核对普通 POU DINT→TIME、根 GVL BOOL→DINT 及 TIME→BOOL，三次 `set-type` 成功；保存前与保存版编译各为 0 错误、1 条 CmpLog 警告，保存关闭重开及相关 ST 原文读回通过。另一独立夹具先准备并编译 DINT 转换调用，再由一次 DSH CLI 自然语言任务实际以 `set-type` 改为 TIME/T#5s，并仅调整指定调用；10 项工程操作成功，两次编译各 0 错误、1 条 CmpLog 警告，保存版复编哈希与最终指定文件相同。模型第一次 `code_apply_change` 带无关访问器参数，被 Schema 拒绝后改正；另有一次多余辅助文件查找与多次进度记录，均保留原始证据。没有调用 `project_compare` 或建立业务副本。工程闭环和本轮变量工具使用通过；流程有辅助调用偏多，答复展示保留原始措辞。DSH 候选连接的 0.26.0/28 工具握手及模型调用有证据；恢复的日常 0.25 入口仅核实了进程路径，最终握手和模型接收未另取证。Codex 入口未升级；实际计时、设备/I/O、桌面交互和点击未验证。

合并提交 `8c324cd1835fc2d136bda0a4c67915a7ef7b9313` 保留原候选及补修历史，产品源码与最终分支一致。Git 合并不代表 DSH 已加载；部署和最终连接证据单独记录。2026-11-13 从该合并后的等价产品建立独立固定构建，DSH 私人配置仅切换本 MCP 的入口，旧进程正常退出，新子进程指向固定 0.26 构建；原数据目录、登记和旧租约哈希未变。最终 DSH 连接的 initialize／tools-list 原文与模型接收未取得，不把进程启动写成完整连接验收。Codex 0.16 入口未改，未提交工程或模型任务。

### 候选补修：旧副本的部分写入异常

在原候选中，`project_open_copy` 登记的工程执行 `set-type` 时，如声明已改变而实现写入或读回失败，桥接可能自动写回旧文本并进行 `recovery-` 保存重开，返回 `failed/recovery=succeeded`。这与直接编辑模式的保全规则不一致。补修只收紧 `set-type` 的异常分支：进入写入后结果不确定时保留检查点和原始异常，不反向修改声明或实现，不进行恢复性保存或额外重开，返回 `unknown` 并冻结后续写入。写前冲突、正常成功、去重及无变更请求仍沿用原规则；其他动作的恢复策略未改。

修复前，生产桥接原生接口替身与离线服务夹具的测试均失败，证实旧副本发生反向写入及恢复成功报告。修复后的生产替身覆盖直接编辑与旧副本两种模式的声明部分改变、实现写入失败、写后读回不一致、保存及重开异常，并核对只发生原请求写入、原始和最终清理异常分别保留。离线服务测试核对两种模式的 `unknown`、原操作查询及冻结后拒绝新写。补修产品源码的完整回归为 401/401，测试矩阵在该运行期间增加了写后读回不一致等替身场景，最终文件另以定向 16/16 及独立生产替身测试复验；这些计数不相加。它们不代替真实 IDE 故障注入；原 MCP 和 DSH CLI 正向验收仍归属上文固定产品，补修后没有重跑工程或模型任务。


## S4b 第二子阶段：功能块输入／输出（0.25.0 限定范围已合并）

`variable_edit` 的 `add`、`set-initializer` 可显式传 `section: VAR_INPUT` 或 `section: VAR_OUTPUT`，仅处理普通用户 ST FUNCTION_BLOCK 中已存在且唯一的相应声明块。新增普通 BOOL／DINT／TIME 单变量必须给出类型和受限字面初值；修改仅替换已有单变量的显式初值。服务重读实际源码和磁盘版本，检查同一功能块其他声明区的变量重名，新增前还核对直接 Method／Property 的名称和原生子对象身份。写前检查点、去重、写后读回、保存重开及结果不确定冻结沿用旧机制。省略 `section` 的旧调用仍定位普通 POU 的 VAR 或根 GVL 的 VAR_GLOBAL；`set-member-initializer` 拒绝 `section`。

缺失或重复声明块、联合声明、地址绑定、RETAIN／PERSISTENT 等特殊声明、解析缺口以及类型、名称、方向变更均不在本子阶段。VAR_IN_OUT、Method／Property 内声明、数组和结构体变量及运行值写入也不支持。功能块 VAR_INPUT 的源码初值发生于实例初始化；显式调用实参会对该次调用赋值。不能把修改初值说成调用方显式传入的时间已改变，也不能据此推断运行当前值。

候选版内声明块边界补修：显式选择 `VAR_INPUT`／`VAR_OUTPUT` 时，写前先统计源码中全部同类块，包括空块及带 `RETAIN`、`NON_RETAIN`、`PERSISTENT`、`CONSTANT` 或属性的块。只有唯一、普通且边界完整的目标块可编辑；另有同类块时，即使目标变量名唯一也拒绝。`add` 与 `set-initializer` 使用相同判定，不自动合并或重写声明块。此补修仅收紧异常声明的写前拒绝；此前真实 MCP 和 DSH CLI 正向验收归属原候选版本，补修后未重新执行工程任务。离线失败复现、修正测试和完整回归见补充复核包；原首次失败及流程、答复偏差继续保留。

验收归属：原固定产品 `9b5d0fcb08cc2e5bf80c2a63becd3ef6aa9ac3c6` 的独立真实 MCP 测试覆盖输入、输出两区的 BOOL／DINT／TIME 新增及三种已有初值修改；一次 DSH CLI 模型任务实际使用 `section` 新增两个变量、修改输入初值，并用旧源码编辑能力接入实现和调用。两套工程均真实编译、保存关闭重开、保存版复编和目标读回；各两次编译为 0 错误、1 条既有 CmpLog 警告。CLI 20 项成功工程操作之外有两次参数拒绝、一次辅助读取失败和多余辅助查找；未调用比较，未观察运行。最后的声明块边界补修另有定向36/36和完整回归395/395，计数不相加，未重跑真实工程或模型任务。原验收结束时日常 DSH 固定入口为 0.24；后续实际加载版本按部署连接证据核对，恢复进程不等于握手或模型接收。

`variable_edit` 以 `add` 或 `set-initializer` 为动作，服务在受管理队列内重新读取目标声明，再生成插入单条声明或替换显式初始化值的最小源码差异。它沿用完整对象哈希、工程快照、磁盘哈希、写前检查点、请求去重、保存关闭重开及读回。调用者提供精确 Application 和对象身份；用户只需说明工程和目标。

首版只接受普通 ST PROGRAM／FUNCTION／FUNCTION_BLOCK 的 `VAR` 局部声明，以及 Application 根 GVL 的 `VAR_GLOBAL`。新增必须给出 `BOOL`、`DINT` 或 `TIME` 类型及初值。变量名限定 ASCII 字母或下划线起始，后续为字母、数字或下划线。BOOL 为 `TRUE`／`FALSE`，DINT 为 -2147483648..2147483647 的规范十进制整数，TIME 为非负整数 `T#...ms`／`T#...s`，服务限 0..60000 ms。本机真实编译已覆盖 `T#0ms`、`T#10ms`、`T#60000ms`、DINT 两端值及 BOOL；这是服务允许范围与代表性边界的验证，不是厂商 TIME 全部取值范围的结论。

候选版内名称边界修正：新增变量名按不区分大小写的完整词元拒绝 ST 语法、类型、运算和 CODESYS 保留名称（例如 `IF`、`END_IF`、`CASE`、`AND`、`FOR`、`BOOL_TO_INT`）；连续下划线和其他非首版普通标识符形式也拒绝。`IfEnabled`、`CaseCount`、`ForDelay` 之类含关键字子串的名称可以使用。规则参考 CODESYS 官方的[关键字](https://content.helpme-codesys.com/en/CODESYS%20Development%20System/_cds_keywords.html)、[变量命名规则](https://content.helpme-codesys.com/en/CODESYS%20Development%20System/_cds_rules.html)和[保留名称诊断](https://content.helpme-codesys.com/en/CODESYS%20Development%20System/_cds_error_c0543.html)。本服务只允许首版普通 ASCII 名称，不支持反引号转义、厂商扩展标识符，也不声称已枚举 InoProShop 所有专有名称。此校验在派发写入前执行，不以写入后编译判断名称是否合法。

第二轮名称边界补修将官方[内建运算符分类及转换形式](https://content.helpme-codesys.com/en/CODESYS%20Development%20System/_cds_struct_reference_operators.html)纳入写前判定：算术、位移、选择、比较、地址和数值运算符（例如 `ADD`、`SIZEOF`、`SHL`、`SEL`、`ABS`），以及显式 `SOURCE_TO_TARGET` 和重载 `TO_TARGET` 类型转换。只按完整名称、大小写不敏感匹配；`AddCount`、`SizeOfBuffer`、`ToBoolFlag` 等仍可用。普通库函数名称不因属于库而整体列入禁用清单。类型集合依照所引 CODESYS V3 资料，不推断厂商专有运算符或所有目标组合均受本机编译器支持。第一轮 `IF` 缺口与本轮 `ADD` 缺口的首败记录分别保留。

S4a 的 `set-initializer` 仅替换一个已明确声明的显式字面初值。联合声明、多个合适声明块、无显式初值、特殊修饰、AT、聚合成员、数组元素、访问器内变量、类型或名称修改均拒绝。变量表是源码声明解析，不是原生符号表、语义引用分析或运行变量采集。

## S4b：已有具名聚合直接成员（0.24.0 限定范围已合并）

新 `set-member-initializer` 动作只修改 Application 根 GVL 普通 `VAR_GLOBAL` 单变量的已有最外层具名成员。父变量类型必须是同一 Application 根节点内唯一的原生 ST 结构体 DUT；字段在其真实声明中唯一，类型仅 `BOOL`、`DINT` 或 `TIME`。字段类型由服务重读 DUT 确认，不由调用者填写，也不由 `variable_inspect` 的语法成员行推断。字面量及界限沿用 S4a。调用方提供父变量 `name`、独立 `memberName`、当前 `typeObjectId`、`expectedTypeHash` 和 `expectedOldInitializer`，并提供 GVL 的 `objectId`、`expectedHash`、工程 `expectedSnapshot` 与 `expectedDiskHash`；用户不需要填写这些内部证据。

服务在原队列中重新读取 GVL，分页枚举同一 Application 的受支持对象，重读精确 DUT，解析父变量和结构体字段，再从 LF 规范原文中重算唯一字面量的 UTF-16 范围。原生写入边界再次核对结构体身份、源码哈希和工程/磁盘版本；写后核对只改变指定成员值，保存关闭重开后再次核对 DUT。相同值返回 `noOp`，不生成保存证据；重复 `requestId` 返回原操作。旧 `add`、`set-initializer` 拒绝成员专用参数，原 27 项其他工具的输入不变。

例如 `Config2 : ST_AlarmConfig := (DelayTime := T#5s);` 可在真实 DUT 的 `DelayTime : TIME` 字段与父变量原值均确认后，仅将 `T#5s` 改为 `T#8s`。`Config.DelayTime`、字段声明初值、注释、其他成员及实现不应改变。限定名称、库或命名空间限定类型、联合/特殊声明、缺失或重复成员、目标表达式或嵌套目标、数组及不完整边界都拒绝；不会补成员、修改类型或写入运行变量。这里确认的是本地声明和显式初始化语法，不是完整编译器符号解析或运行值观察。0.24.0分支的386项完整回归与其后14项定向分别通过；正确登记目录的独立真实MCP核对了三种字段及保存版编译，一次DSH CLI模型任务核对TIME目标。最初开发端误用另一份历史登记目录，且验收脚本曾因错误字段断言停止，两份原记录均保留；最终小幅冻结边界收紧后没有再次运行完整回归。CLI两次编译各0错误、1条CmpLog警告，辅助文件查找偏多，原答复将字段类型误写为`TYPE`；工程闭环通过，流程及展示保留偏差。限定功能已合并 main；日常固定入口实际加载与此次候选模型验收分别取证。

编译、保存和目标读回仍须按任务执行；本工具写后保存重开不代替编译。默认流程不采集比较基线。候选固定构建已在原 DSH 登记数据目录用独立工程完成真实 MCP 类型边界验证，并由一次 DSH CLI 模型任务完成 GVL 初值修改、新增及第二路调用接入；保存前与保存版各一次编译，均为 0 错误、1 条 CmpLog 警告。开发端第一次闭环误用另一份历史数据目录，其证据单列且不算原目录验收。CLI 另有一次辅助 IPC 文件过早读取失败，随后使用原操作状态取得终态；模型增加若干不必要的辅助查询，答复没有附完整覆盖证明。CLI 不等于桌面交互或运行验证，日常 DSH 仍使用原 0.22 固定入口。

名称边界修复前定向首败为 8/10（规划器和服务层各一项失败）；修复后构建、类型检查、定向 10/10、完整回归 373/373 通过，定向属于完整集合，不累加。原真实 MCP 和 DSH CLI 正向工程证据仍归属修复前候选提交，并非本次修改后的重新实测。本次不向真实 IDE 提交非法名称，也不重放原模型任务。

第二轮在提交 `53746dc52390cddb70dd1b40d71692ea8d388020` 上的新增首败为 9/11：规划器接受 `ADD`，离线服务夹具派发 `read`、`change` 并返回成功。补修后名称定向 11/11，含变量解析及契约的相关回归 29/29，构建和类型检查通过；这次没有重跑完整回归。上段 373/373 仅属于前一提交，不能记为本轮补修后的全量结果。旧真实 MCP 和 DSH CLI 不重放，日常 DSH 仍为 0.22，Codex 入口不变。

## 补写缺失的显式成员初始化（0.35.0 已合并候选）

新增 add-member-initializer，仅支持 Application 根 GVL 普通 VAR_GLOBAL 的已有唯一单变量。父变量必须已经具有完整、非空、可解析的具名聚合；类型由同 Application 根 ST 结构体 DUT 的原生身份、原文及版本确认，目标为其唯一直接 BOOL、DINT 或 TIME 字段。初值仍限 BOOL TRUE/FALSE、DINT -2147483648..2147483647、TIME 0..60000ms 的既有字面形式。

例如 Config2 原文为 ST_EditConfig := (DelayTime := T#5s, Count := 7)，DUT 已有 Enable : BOOL，本动作仅插入逗号及 Enable := TRUE。用户可说：

> 在指定工程中，只给 Config2 的已有聚合补写 Enable := TRUE；确认字段已经存在但尚未显式初始化，保留其他成员和 DUT，编译并保存重开读回。

Agent 读取 GVL、DUT、工程和磁盘版本，提交 name、memberName、initializer、typeObjectId、expectedTypeHash 等内部证据。新动作不传 expectedOldInitializer；旧 set-member-initializer 必须传旧值，仍拒绝缺失成员。成员分页零结果不能证明不存在：服务完整解析当前父声明与 DUT，拒绝大小写重复、未知字段、缺失/空/不完整聚合、嵌套、数组、特殊声明和其他声明区。

单点插入保留原成员顺序、原值、空白、注释与原生换行；原文、DUT 或磁盘变化拒绝。写后和保存重开同时核对规范化声明、原生原文哈希与 DUT 版本。部分写入、证据发布失败或无法确认时保留首次异常并冻结，不反向编辑或恢复性保存。源码初值不是运行值。本功能不新建结构体字段；其他 S4b 范围未随本阶段交付。

## 给已有普通变量补写初值（0.36.0 已合并候选）

add-initializer 只处理普通原生 ST PROGRAM／FUNCTION／FUNCTION_BLOCK 的普通 VAR，或 Application 根 GVL 的普通 VAR_GLOBAL。目标必须是已存在、唯一的单变量，实际类型为 BOOL、DINT 或 TIME，完整原文确认没有显式初始化。BOOL 限 TRUE/FALSE，DINT 为 -2147483648..2147483647，TIME 沿用 0..60000ms 的限定字面量。

> 在指定工程中，读取已有 TIME 变量 Delay；仅在它没有显式初值时补写 T#8s，保留其他源码，编译、保存关闭重开并读回。条件不符或出现冲突、unknown 时停止。

Agent 查询内部对象身份及当前 expectedHash、expectedSnapshot、expectedDiskHash，提交 action、name、initializer。新动作不接收 type、section、expectedOldInitializer、expectedOldType 或成员参数。已有初值即使等于请求值也拒绝；同一 requestId 返回原结果。旧 set-initializer 仍仅替换已有显式值。

服务完整解析声明和可信分号边界，原生句柄核实对象／Application 及 ST 实现标识；仅作一次原文插入，不重写整个块。原有名称、类型、分号、空白、注释、CRLF、其他声明和实现区保持。写后和保存重开核对原文、对象及 ST 证据；不确定时保留首次异常并冻结，不回滚或恢复性保存。

不支持 VAR_INPUT／VAR_OUTPUT、Method／Property、无变量时创建、类型别名、数组、聚合、联合声明、AT、RETAIN／PERSISTENT、特殊修饰、重复块和解析缺口。分页零命中或缺少 initializerRaw 不能证明无初值。源码初值不是运行值。验证与限制见[本轮记录](variable-initializer-add.md)。

0.36.0真实工程覆盖PROGRAM VAR与根GVL；FUNCTION、FUNCTION_BLOCK普通VAR的保护有离线测试，本轮没有其新增真实工程验收。构建、入口和连接状态见[合并收尾](variable-initializer-0360-merge.md)，不代表整个S4b完成。


## 历史0.39分支：已有普通结构体新增字段（当时未合入 main）

`add-struct-field` 保留在原 `codex/struct-field-add` 与 `codex/resident-mcp-session` 历史中；真实验收在准备阶段停止。当时的 `codex/resident-merge-prep` 已移除此动作，`variable_edit` 恢复main 0.38输入及原动作语义；不可调用新增字段。原[设计](struct-field-add.md)、[失败记录](struct-field-add-acceptance.md)保持原样。其恢复需另行授权及真实验收，本轮不继续。
