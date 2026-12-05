# MCP 当前范围与剩余主线

0.65.0 功能分支已在两份 AM610 工程验证常驻 `library_placeholder_clear`。直接 MCP 和 DSH CLI 各清除一次已有普通占位符的应用级显式覆盖，各自动保存一次并完成独立读回和显式内存编译。实际有效解析均由设备报告为 CAA Mathematics 3.5.11.0。[写前条件、真实结果及退出记录](resident-library-placeholder-clear-0650.md)

DSH 日常 CLI 已部署 0.64.0，使用固定版 `0.64.0-d4292e8cb599`，回退版为 `0.63.0-16ce50433712`。两份独立 AM610 工程均通过常驻 `library_placeholder_resolve` 将普通占位符的应用级显式覆盖从 3.5.7.0 更新为 3.5.11.0，各设置、保存和显式内存编译一次。日常验收的一次 `environment_inspect {}` 返回 0.64.0。[三次工程记录、退出和清理](resident-library-placeholder-resolve-0640.md)

0.63.0 部署时，DSH 日常 CLI 使用固定版 `0.63.0-16ce50433712`，当时的回退版为 `0.62.0-dc71d7e08b9b`。在两份独立 AM610 工程中，直接 MCP 和 DSH 均添加了指定版本的直接库引用，各自动保存一次并显式编译通过。直接 MCP 另验证了精确重复请求零添加、零保存。日常 CLI 的一次环境查询返回 0.63.0，模型工具头与正式连接的 38 项工具对应。[验收范围、首次失败与修复记录](resident-library-reference-add-0630.md)

0.62.0 合入 main 时，DSH 日常 CLI 使用固定版 `0.62.0-dc71d7e08b9b`，回退版为 `0.61.0-72c5bedb1868`。两端从同一本机 IDE 仓库枚举了 1012 条安装记录，按过滤结果分页并读取所选版本的详情，工程修改、保存和编译均为零。[常驻安装库目录实测与部署](resident-library-catalog-0620.md)

main 已包含 0.61.0 常驻工程直接库引用查询。两端均实读 17 条，覆盖同清单分页和字段原文读取，并以零修改、零保存、零编译正常关闭。0.61.0 部署时，DSH 日常 CLI 使用固定版 `0.61.0-72c5bedb1868`，当时的回退版为 0.60.0。[常驻库查询实测](resident-library-inspect-0610.md)

0.60.0 已合入 main，并在两份独立 AM610 工程验证常驻 `task_call_replace`。MainTask 三条调用中仅替换第 2 条，原中文备注及两侧调用顺序保持，两端各保存一次并显式编译通过。DSH 有 17 次状态查询偏离提示规定的参数形式。0.60.0 部署时，日常 CLI 使用固定版 `0.60.0-910804607861`，回退版为 0.59.0，当时安排先做库查询。[范围、实际工程结果与此前停止记录](resident-task-call-replace-0600.md)

0.59.0 合入 main 时已验证为 AM610 现有普通 Cyclic 任务追加同一 Application 的一个根级 ST PROGRAM。两份独立工程均保留原调用顺序和备注，追加后在原路径自动保存一次，显式编译后读回程序与任务。当时 DSH 日常 CLI 使用固定版 `0.59.0-7c4c51ea75ce`，当时的回退版为 0.58.0，后续安排为在原位置替换一条调用。[实测结果与适用边界](resident-task-call-append-0590.md)

main 的 0.58.0 候选已验证在打开的 AM610 Application 中新建普通 Cyclic 任务，将同一 Application 的一个已有根级原生 ST PROGRAM 绑定为唯一首调用。创建后在原路径保存一次，保持工程打开。两份独立工程共完成 23 项原生操作和两次内存编译。0.58.0 部署时，DSH 日常 CLI 已通过该固定版验收，回退版为 0.57.0。当时安排先迁移调用追加，随后迁移单条替换。[适用条件与两端工程记录](resident-task-create-0580.md)

main 的 0.57.0 候选已在两份独立工程验证 `task_inspect` 和 `task_config_update`。写入限选定 Application 中已有 Cyclic 任务的周期和优先级。直接 MCP 验证两字段修改、保留优先级和同值零保存，DSH 验证仅修改优先级并保留原周期。两端均已正常退出。DSH 日常 CLI 已连接 0.57.0 固定版，0.56.0 可回退。[范围与验收结果](resident-task-config-0570.md)

已发布 **v0.43.5 Windows 限定离线版，38 项工具**。常驻会话支持显式打开、必要的列举与读取、根普通 ST POU 实现区修改，以及[根普通 STRUCT 限定字段新增](resident-struct-field-add.md)。实际修改经读回后自动保存原路径并保持打开；按明确请求编译当前内存。其余工程工具沿用各自 batch 范围。桌面客户端的实际覆盖范围见[双桌面验收](desktop-release-acceptance-0435.md)。0.43.0 固定构建和 DSH 连接的原始归属见[当时的收尾说明](0430-merge-closeout.md)。

自 0.46.0 候选版起，已支持在常驻工程中新增带初值的普通 BOOL、DINT、TIME 变量，也支持修改、补写已有变量的显式初值。[普通变量新增](resident-variable-add-0460.md#真实工程结果) · [已有初值修改](resident-initializer-0440.md#整合候选的真实验收) · [缺少初值补写](resident-add-initializer-0450.md#真实工程结果)

以下2026-11-25基于main `b664e15e6ceaa83ecb36c313176a68db346c36be` 的工具分类按原时点保留；当前常驻边界以上述说明和[当前连续读改范围](resident-autosave.md)为准。功能入口见[README](../README.md#可以做什么)，使用方式见[简明指南](getting-started.md)，阶段细节见[路线图](../agent.md#2-路线与优先级)。

## 产品边界

0.56.0 部署时，候选版已在两份独立工程中验证常驻结构分页、Application 直接根文件夹创建和 ST PROGRAM、FUNCTION、FUNCTION_BLOCK 移动。文件夹内按原 GUID 读改了函数、Method 及 Property 的 Get/Set。同位置请求的原生移动与保存均为零次。DSH 的工程操作通过，状态查询有 17 次偏离指定的选择器。当时 DSH 日常 CLI 已接入 0.56.0，0.55.0 固定版可回退。[对象组织范围与工程验收](resident-object-organize-0560.md) · [日常入口](resident-object-organize-0560.md#日常入口与-cli-接入)

自 0.55.0 起，根普通 ST 功能块支持[直接 PUBLIC DINT 可写属性创建及两侧源码编辑](resident-property-set-0550.md)，支持[直接 PUBLIC DINT 只读属性创建与 Get 编辑](resident-property-get-0541.md)，也支持[直接 PUBLIC 方法创建与修改](resident-method-0530.md)。Application 根 GVL、普通 STRUCT、普通 enum 及限定一维 DINT 数组可在常驻工程中创建并自动保存一次，编译须明确请求。[声明创建范围与验收](resident-declaration-create-0520.md) · [ST POU 创建](resident-pou-create-0510.md)

从 0.50.0 起，常驻根 GVL 可编辑完整、非空的具名聚合初值，支持替换一个已有显式值或补写一个缺少显式值的直接字段。类型须为同一 Application 的根 STRUCT，全部直接字段均为普通 BOOL、DINT 或 TIME。补写时若该成员已有值，请求会被拒绝。[成员替换](resident-set-member-initializer-0490.md) · [成员补写与关闭取证边界](resident-add-member-initializer-0500.md) 常驻根普通 ST POU 的普通 VAR 和根 GVL 的 VAR_GLOBAL 也支持同步修改已有单变量的类型和显式初值。[类型与初值同步修改](resident-variable-set-type-0480.md)

0.47.0 已验证根级无子对象普通 ST 功能块的输入、输出区变量新增、已有初值替换和缺失初值补写。[变量编辑说明](variable-edit.md) · [直接 MCP 与 DSH CLI 验收](resident-fb-interface-0470.md#真实工程结果)

常驻迁移先做变量连续编辑（普通新增、FB 输入输出、类型与初值同步、聚合成员），随后依次做对象创建与组织、任务配置、库管理。每项先完成所需查询。已合入 main 的 0.46.0 已通过[普通变量新增验收](resident-variable-add-0460.md#真实工程结果)，范围为根普通 ST POU 的 VAR 或根 GVL 的 VAR_GLOBAL，类型限 BOOL、DINT、TIME，要求提供字面初值。更广离线类型和设备参数逐项限定，原生阻断项待新证据，在线能力后置。

交付范围是 MCP 工程能力、契约、InoProShop 适配及必要保护；复用 DSH／Codex 的聊天、模型和执行循环。独立 GUI、代码工作台、自建 Agent 客户端提议已作废，不进入当前路线。产品不新增通用 Agent／多 Agent 框架、向量库、插件市场或远程部署平台。使用现成聊天协调开发不等于在产品内建设这些能力。

已验范围仍以本机 InoProShop 1.9.1.6、具体对象／设备及各工具限制为准。下面的归类不是 38 项工具所有路径的质量复验，也不补造对历史每次操作的授权。

## 38 项工具的完整对应

核对来源为[当前契约快照](tool-schemas.json)、[注册入口](../src/server.ts)、[契约定义](../src/contracts.ts)，并比对 [0.17 基线 22 项契约](https://github.com/ningtaosong/inoproshop-engineering-mcp/blob/dc4f462570717c14a818648e4f62d3226c4eb045/docs/tool-schemas.json)及[首次入库阶段路线图](https://github.com/ningtaosong/inoproshop-engineering-mcp/blob/3876c3bbde2ba3a8593b9cf8a3cbf18f13f426b1/agent.md)。每个工具在本表只列一次。

| 工具 | 范围归属 | 当前能力入口或关键限制 |
| --- | --- | --- |
| `environment_inspect` | 0.17 既有基线 | 服务及环境信息；能力审计未验证项不能写成工程验收通过 |
| `session_status` | 0.17 既有基线 | 会话与冻结状态；不处理历史工程 |
| `project_list` | 0.17 既有基线 | 已登记工程及身份 |
| `project_create` | 0.17 既有基线 | [固定最小 AM610 原生新建](project-create.md)，不是任意设备工程生成器 |
| `project_open` | 0.17 既有基线 | [直接打开指定工程](direct-project-edit.md)，默认编辑原指定路径 |
| `project_open_copy` | 0.17 既有基线 | 显式旧副本接口兼容保留，不作为默认流程 |
| `project_activate` | 0.17 既有基线 | 显式切换已登记工程 |
| `object_list` | 0.17 既有基线 | 对象定位、分页及覆盖缺口 |
| `object_read` | 0.17 既有基线 | 受支持对象的声明／实现与版本 |
| `project_search` | 0.17 既有基线 | [字面及标识符词元](identifier-search.md)，不是语义绑定 |
| `variable_inspect` | 0.17 既有基线 | [声明与初始化成员定位](variables.md)，保留解析缺口 |
| `variable_usages` | 原路线 S7a | [限定 ST 静态用法查询](variable-usages.md)，不能证明全工程无引用 |
| `library_inspect` | 批处理基线、常驻已于 0.61 交付 | 分别读取[直接引用、默认声明、显式覆盖和有效解析](library-inspect.md)；[常驻分页和字段原文](resident-library-inspect-0610.md)已在两份独立工程验证 |
| `library_catalog` | 批处理基线、0.62 常驻日常版 | [本机已安装库身份目录](library-reference-add.md)；[常驻过滤、分页和精确身份详情](resident-library-catalog-0620.md)已在两份独立工程验证 |
| `library_reference_add` | 批处理基线、0.63 常驻已部署 | [批处理合同](library-reference-add.md)；[常驻精确添加、保存与重复确认](resident-library-reference-add-0630.md) |
| `library_placeholder_resolve` | 批处理基线、0.64 常驻已部署 | [批处理合同](library-placeholder-resolve.md) · [公开页、双端保存及重复确认](resident-library-placeholder-resolve-0640.md) |
| `library_placeholder_clear` | 批处理已验；0.65 常驻功能分支双端已验 | [批处理合同](library-placeholder-clear.md) · [常驻清除后的实际解析、保存与终读](resident-library-placeholder-clear-0650.md) |
| `task_inspect` | 0.17 既有基线 | [任务可读配置和调用](task-config.md)，非空备注解析边界按原记录保留 |
| `task_config_update` | 原路线 S1 | [已有周期任务的周期和优先级](task-config.md) |
| `task_create` | 原路线 S8a | [新建周期任务并绑定首个 PROGRAM](task-create.md) |
| `task_call_append` | 原路线 S8a | [末尾追加 PROGRAM](task-call-append.md)，保留原调用顺序与备注 |
| `task_call_replace` | S8a 后续细分 | [原位置替换一条调用](task-call-replace.md)，旧 PROGRAM 定义保留 |
| `project_compare` | 0.17 既有基线 | [按需比较](post-change-baseline-compare.md)，仅支持源码及可读任务配置 |
| `project_structure` | 0.17 既有基线 | 原生对象树、身份及覆盖缺口，包含非 ST／未知节点 |
| `folder_create` | 原路线 S3 | [Application 根文件夹创建](object-organize.md) |
| `object_move` | 原路线 S3 | [同 Application 限定 ST 对象移动](object-organize.md)，不提供调用重排 |
| `device_catalog` | 原路线 S6a | [本机设备描述目录](device-catalog.md)，描述版本不是现场固件 |
| `io_mapping_inspect` | 原路线 S8b | [已验 AM610 HIGH_SPEED_IO 连接器 2 只读查询](io-mapping-inspect.md) |
| `device_inspect` | 0.17 既有基线 | 目标设备的可访问身份、连接器和离线参数，不等于完整配置 |
| `pou_create` | 0.17 既有基线 | 根级 ST POU 创建；PROGRAM 不自动绑定任务，FUNCTION 返回类型有限定 |
| `declaration_create` | 批处理已交付；0.52.0 已验证[常驻根声明创建](resident-declaration-create-0520.md#真实工程验收) | 根 GVL／结构体及[限定枚举](enum-dut.md)、[一维数组 DUT](array-dut.md) |
| `method_create` | S2a 批处理已交付，0.53.0 已通过[常驻方法创建与修改验收](resident-method-0530.md) | 根普通 ST 功能块的直接 PUBLIC void 或 DINT 方法 |
| `property_create` | S2b 批处理已交付，0.54.1 支持常驻只读属性，0.55.0 已支持常驻可写属性 | 根普通 ST 功能块的直接 PUBLIC DINT 属性。省略模式创建只读 Get；显式 `read-write` 保留工厂创建的 Get 和 Set，可分别读取及编辑。[可写属性工程验收](resident-property-set-0550.md) · [只读属性与重开条件](resident-property-get-0541.md) · [批处理合同](properties.md) |
| `code_apply_change` | 0.17 既有基线 | 受保护的限定源码修改，子对象范围见各专题，不是任意工程配置写入 |
| `project_build` | 0.17 既有基线 | 实际离线编译及诊断；编译通过不是 PLC 运行验证 |
| `variable_edit` | 原路线 S4，含后续细分动作 | [限定变量、初值、类型与聚合直接成员编辑](variable-edit.md)，S4b 未全部完成 |
| `project_save` | 0.17 既有基线 | 保存关闭重开及读回，编译证据须对应最终文件 |
| `operation_status` | 0.17 既有基线 | 查询原操作；正式隔离仅观察，reconcile 不重放 |

合计 **22 项基线＋14 项原阶段工具＋2 项后来细分工具＝38 项**。后两项是占位符覆盖清除、任务调用替换；原路线未逐字单列它们，不改写其追加时点。0.35／0.36／0.38及原独立分支0.39（本候选未纳入）是 `variable_edit` 的动作／作用域细分，没有增加工具数。此计数不能换算阶段完成率。

## 兼容接口与证据边界

- 默认直接修改用户指定工程；`project_open_copy` 仍是显式兼容接口，新源创建受管理副本，已有登记复用原副本，不覆盖来源。不因文档整理删除该接口。
- `project_compare` 只在用户明确要求比较时使用。`capture` 采集精确 Application 的受支持源码与实际可读任务配置，直接编辑用 `current-project`；`working-copy` 保留旧兼容语义，`registered-source` 仅适用于有独立来源的旧副本。`compare` 引用两项成功采集记录，按应用相对路径和类型匹配，不猜重命名；设备／I/O、其他对象和运行行为不在范围内。修改前快照不能事后补造，比较版本不替代操作快照或磁盘版本。
- 新增初值、源码初值、任务周期及调用顺序属于离线配置。只有任务集合与 PROGRAM 身份目录按唯一身份对齐，任务内调用顺序、备注、绑定、源码和配置仍严格核对；不提供重排工具。
- `io_mapping_inspect` 的首项 getter 与同状态导出完整列表是两层证据；变量声明原生绑定身份、最终自动地址、方向参照方与 PLC 运行仍缺证。26 项只是原夹具的两个参数根和 24 个 BOOL 成员，不是所有工程的物理点数。
- 占位符覆盖清除已交付；普通直接引用移除未交付。历史[移除探测](library-reference-remove-probe.md)中“清除覆盖未实现”只描述当时状态，不撤销后来的[0.37 交付](library-placeholder-clear-0370-merge.md)。

## 剩余主线与恢复条件

发布时的完整分类见[归档的剩余事项](readme-history-20261202.md#未完成功能与计划阶段)，不把已交付的清除覆盖、静态用法查询或调用替换继续列为未完成。执行顺序和范围变更规则只在 [agent.md 前部](../agent.md#当前路线与范围变更规则)集中维护；后续任务须明确要求先读最新 main 的 agent.md 与 README，规划文件不会自动注入运行时。

1. 常驻变量的普通新增、FB 接口、类型与初值同步、聚合成员编辑，以及根 POU、根声明和直接 Method 已完成限定验收。main 已包含通过限定工程验证的常驻只读 Property/Get，0.55.0 候选已合入并验证可写属性、两侧源码编辑及任务程序中的赋值与读取。常驻对象组织已随 0.56.0 完成限定工程验收。0.57.0 已完成常驻任务查询及已有周期任务的周期和优先级配置。0.58.0 已完成常驻创建周期任务及绑定首调用的限定验收。0.59.0 已验证末尾追加调用。0.60.0 已验证原位置替换调用。0.61.0 已完成工程直接库引用查询。0.62.0 已完成常驻本机已安装库目录查询。0.63.0 已完成常驻 `library_reference_add` 的双端工程验收、合并和日常 CLI 部署。0.63.0 部署时安排的下一项常驻 `library_placeholder_resolve` 已在 0.64.0 完成限定验收、合并和日常部署。当时安排的常驻清除已在 0.65.0 功能分支完成双端工程验收，日常入口仍为 0.64.0。更广变量类型、设备参数及其他离线能力按场景限定，读取提速列入整体发布后待办。见[当前路线](../agent.md#当前路线与范围变更规则)及[原结构体字段批处理记录](struct-field-add.md)。
2. **受阻／暂缓：** S5 普通库移除须补精确原生选择与使用／反向依赖覆盖；S6b 设备添加须有实际对端连接器与父设备归属证明；S7 须有原生或明确受限的引用身份与覆盖，再评估安全重命名／删除。S8 任务移除须厂商修复或修正的公开接口，重排须可信公开行级操作；映射写入须有效 I/O Application、重复映射和输入变量写引用证据；PDO 须正常实例及可信当前配置读取入口。S8 只在有新证据时恢复，不反复扫描旧归档或通过写入绕过前提，不阻塞已交付的限定离线流程；但须在离线收尾中明确列为缺口，不能算完成或静默删出路线。
3. **S9 在线后续：** 按2026-11-30决定，先完成约定离线功能清单及真实MCP／DSH验收、复核已知限制，再安排在线读取、运行值写入和Online Change。仍需测试PLC和独立授权，中途取得PLC不自动开工。不把离线完成扩大为所有可能接口穷尽，也不以编译通过替代运行证据。

文档合并完成状态以 Git 和收尾记录为准，已完成步骤不重复。既定下一项不在本轮执行，其他事项仍是候选方向，没有日期承诺。调整顺序或新增能力须按 agent.md 说明关系、影响与必要性，并经用户明确同意；不能以旧原型、助手建议或探测受阻自行扩展范围。原 S1–S9 未全部完成。v0.43.5 的发布范围限于 Windows 离线工程，生产使用仍未验。

## 辅助维护、客户端与历史记录

DSH 欢迎页／认证、CLI 接入及转储／故障采证单列辅助维护；它们不计入 MCP 业务工具完成率。租约、去重、检查点、隔离、可信退出及异常冻结是现有必要保护，不因归类而删除或放宽。独立探测脚本不是任意执行、设备添加或映射写入 MCP 工具。

沿用[0.38.0 合并记录](fb-interface-initializer-0380-merge.md)：日常配置已指向 `D:\InoPro-Fixed\0.38.0-b664e15e6cea\dist\server.js`，独立连接取得 0.38.0／38 工具；Desktop 最终日常连接、模型实际接收完整初始化正文仍未验。本轮不重取握手或修改 DSH／Codex 配置。早期 CLI 接入及工程闭环仍属于各自受验产品，不用当前独立握手替代。

[历史 README](readme-history-20261202.md) 的阶段记录及 agent.md 的历史段落保留原文、失败、测试计数和提交归属。旧专题的版本和“当前／未实施”按原时点解释，当前功能以本表和 README 为准。unknown、隔离、锁、封存工程、默认环境性能、崩溃根因、CmpLog、脚本信任、Desktop 与实际运行边界均保留；本轮不修改历史终态，不重跑任何工程或模型任务。

## 核对来源

仓库内契约、各专题及固定历史 Git 路线图是可直接复核的主入口。补充本地范围审计为 `D:\InoPro-ScopeAudit-20261124-174442\AUDIT.md` 和 `tool-scope-matrix.json`；它记录界面提议作废、来源指纹和逐工具分类。本页不是只依赖本地目录的产品说明。

最初开发提示词明确复用 DSH、不开发独立前端或通用 Agent 框架；总体规划曾将定制界面列为未来另议，本次已作废。两份本地历史材料不是不可变的历史 Git 文件，其归档 SHA-256 分别为 `673c5402dde3a21e97ef01054c374ddf51e5d9273bcdb9d534af4426f151b672`、`ef99896511b016f528b1be069350737240a2b8258bfea7b689d59ecc50b1a0a3`。本轮核对来源及范围，不据此追认所有历史授权。

本轮仅做文档／链接、工具清单覆盖和产品未变检查；没有启动服务、IDE、Desktop 或模型，没有修改工程、登记、租约、隔离或日常入口，也没有新功能实现。
