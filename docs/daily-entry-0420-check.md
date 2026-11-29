# 0.42.0 日常入口 CLI 接入与正常移交记录

2026-11-29，按用户明确授权正常关闭已保存测试工程、结束持续验收会话，并检查新日常入口。产品基线为 main `080a67eeb403593fdf52d72ba27e83a36d914fec`，0.42.0候选版、38项工具；本轮只增加本记录，不改产品、初始化正文、日常或Codex配置，不合并本记录到main。

## 旧实例正常移交

原工程 `D:\InoPro-Resident-UserSave-20261127\engineering\AM610_UserSave.project` 保持最后保存哈希 `e82cb458647ac8379dc83ae7917abdcd3774b65bbc75104927a90590dd2b3e93`。重新核对进程创建身份、1798份操作账本及无在办操作后，仅一次标准 `Process.CloseMainWindow` 请求正常关闭；未用鼠标、键盘、强杀或回答保存／丢弃提示。IDE原生退出回执为launch `e26830d6-3d38-4d9d-8abd-7accca65c5e5`、最后序号8、退出码0；独立进程句柄观察一致。

既有保存链只读核对通过后，向原驱动提交一次明确授权的finish命令，由既有SDK `shutdown` 正常结束。各进程分别为：IDE4504退出0、SDK10220退出0、驱动1884退出0、MCP70264退出1。不能把SDK正常退出或保存链通过解释为MCP退出质量通过；本轮不扩大生命周期修复。

## 唯一一次新入口连接

安装版DSH CLI/SDK使用日常唯一 `mcp-inoproshop` 条目的相同command、args、cwd、配置环境、超时和65536字节上限；入口为 `D:\InoPro-Fixed\0.42.0-080a67eeb403\dist\server.js`，登记为 `D:\InoPro\.local\dsh-phase4-repair-20261028-A1`。账号依赖沿用原已验私人配置。临时观察器位于CLI宿主侧，读取目标子进程协议；未包装或修改MCP服务入口、参数及配置环境。先通过无工程替身核对，实际完整指令和Schema另行核对。

正式连接 `78072-db85c83f-f3fa-42bb-93c5-119d49a5b012`：SDK86936／创建身份`639315582974880572`，MCP78072／创建身份`639315582998287459`。原始initialize返回0.42.0，完整tools/list为38项、无续页，与受验固定Schema相同；初始化正文65004字节，去末尾空白65003字节，含客户端标题65031／65536字节。实际命令、工作目录及配置环境与日常条目逐项核对。

仅发送SDK initialize与shutdown；没有session/prompt、模型业务任务、tools/call、工程打开、编译、保存、比较或PLC操作。新入口**CLI接入通过**；不是Desktop实际连接、模型接收或工程能力重验。

正常shutdown后，SDK86936退出0；MCP78072的Windows进程句柄退出码1，SDK子进程事件为`code=null / signal=SIGTERM`，两类原始证据并列保留，服务退出质量未通过。独立发现连接84296返回`server/discover -32601`，随后SDK侧观察到SIGTERM；其独立Windows进程退出码未取到，不补造为0。未强杀、未追加结束命令或重发连接。外层本轮取证驱动退出0。

## 保全与边界

历史1798项操作账本、11项unknown、IPC、检查点、隔离及旧锁字节保持，未查询或reconcile历史操作。原登记仍含旧服务锁，未手工删除。正常关闭新增本次resident退出回执及服务生命周期记录，resident stdout日志追加、附属文件修改时间变化，当前工程` .~u`锁由正常关闭消失；这些正常变化单列，不宣称整个目录未变。主文件及日常／Codex配置哈希保持。

审计辅助脚本首次把Windows盘符当ESM URL导致加载拒绝，发生在提交finish命令前；修正为file URL后才提交一次。首败保留，不改写原工程验收。先前两轮DSH写入/自动保存证据仍归704009a，不将本轮只初始化写成再次写入或编译通过。

证据根：`D:\InoPro-Daily-0420-Handoff-20261129`。主要入口为`evidence/formal-connection.json`、`traces`中的原始initialize/tools/list、`evidence/maintenance-process-exits.jsonl`、`evidence/new-process-exits.jsonl`、`evidence/preservation-after.json`及补充ZIP的START_HERE和逐文件清单。私人配置与stderr原文不进入公开包。

Desktop欢迎页、模型上下文、旧服务退出1、性能、崩溃根因、CmpLog、脚本信任及实际运行均保留原边界；未启动后续功能或发布。
