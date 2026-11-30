# 常驻工程：新增普通 STRUCT 字段

2026-11-30，`codex/resident-struct-field-add`，0.43.0 候选版／38 项工具。当前为实现和离线验证阶段，真实 MCP 与一次 DSH CLI 验收尚未执行；不是已合并或日常部署。原批处理探测及失败见[原说明](struct-field-add.md)，其结果不改写。

## 使用范围

在显式 `project_open(sessionMode="resident")` 已打开的自有工程中，用 `object_list`、`object_read` 定位 Application 根节点普通非空结构体 DUT。新增 `variable_edit(action="add-struct-field")`，仅传新字段 `name`、`type`（BOOL／DINT／TIME）及当前对象、Application、工程、磁盘、resident 版本。不传 initializer；旧变量动作仍限 batch，参数和行为不变。

示例：“给指定工程的 ST_Config 新增 BOOL 字段 Ready，不设初值，保留原字段和其他源码；确认修改并保存原路径，保持工程打开。”只有另行明确请求时才编译或关闭重开。内部身份和版本由 Agent 读取，用户无需填写。

原生 DUT 身份 `2db5746d-d284-4425-9f7f-2663a34b0ebc`、根归属、无子对象及完整同名 STRUCT 原文共同确定目标；没有独立 STRUCT 子类型 getter。已有字段也须为可完整解析的普通 BOOL／DINT／TIME 单字段，已有初值限既有字面量规则。拒绝重复名（不分大小写）、关键字、共享声明、空结构、属性、AT、嵌套、数组、别名及解析缺口。不提供删除、改名、改类型、初值修改或通用声明重构。

## 写入与保存

复用原限定规划器。原生桥接在当前句柄完整重读后独立判定，保存检查点，派发前再次核对依赖及磁盘。仅在 END_STRUCT 的可信边界构造插入，保留所有原字段、空白、中文、注释和换行；调用已验的公开 textual_declaration.replace 提交这份最小差异文本。不是开放任意声明写入，code_apply_change 的常驻入口仍只允许 POU 实现区。

即时读回后，Node 独立用原文规划器重算插入位置及全文，并核对 Application 下支持源码、任务调用、直接库等依赖。两侧确认后沿用原自动保存协议：当前句柄公开 save 一次，两次 dirty=false 读回及稳定文件哈希，然后保持打开。不排序任务调用、不放宽非目标内容或 unknown 保护。

保存提交当前工程全部未保存内容，不限本字段。外部磁盘变化、读回不符、保存或证据发布失败均停止；已派发不确定返回 unknown，冻结而不反向写入、恢复性保存或自动关闭。只读不保存，新动作无“同值无修改”分支；已有同名字段直接拒绝。相同 requestId 返回原操作。

## 契约与证据归属

保持 38 项工具。其他 37 项输入 Schema 及全部输出 Schema 保持；variable_edit 增加 action 和仅适用于此动作的 expectedResidentVersion，initializer 改为按动作必填：旧动作仍必须提供，新动作禁止。object_list/read 仅在 resident 增加上述限定 STRUCT 对象，旧 batch 范围不变。

离线验证使用生产 ResidentSession、NativeProjectAdapter 公共对象替身、EngineeringService 和 ResidentChannel，分别覆盖原文插入、写前零派发、部分写入、保存及证据缺失冻结。原生 Python 2.7.7 解析和固定模块加载也单独检查，不以 Python 3 代替。本轮结果和提交归属在复核入口列明；默认 TEMP 耗时及退出缓存告警独立保留，独立测试目录不代表旧环境问题解决。

真实验证计划：审批候选后，核对获准移交的原进程实例，正常关闭旧测试工程且不保存；分别用独立 MCP 夹具和 DSH CLI 夹具验证该动作。每套保留修改前后完整原文、同句柄保存证据和明确请求的编译结果；工程保持打开的证据与后续正常移交分开。不连接 PLC，不以源码布局或编译证明运行行为。日常配置、Codex、历史 unknown／隔离／锁／账本保持。
