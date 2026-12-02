# InoProShop Engineering MCP

在 Codex 或 DeepSeek Harness 桌面聊天中，用中文让本机 InoProShop 打开指定工程、解释 ST 源码、修改程序并离线编译。

**v0.43.5 Windows 限定离线版 · 38 项工具**　[下载 ZIP](https://github.com/ningtaosong/inoproshop-engineering-mcp/releases/download/v0.43.5/InoProShop-MCP-0.43.5-Windows-offline.zip) · [SHA-256 校验文件](https://github.com/ningtaosong/inoproshop-engineering-mcp/releases/download/v0.43.5/InoProShop-MCP-0.43.5-Windows-offline.zip.sha256) · [发布说明](https://github.com/ningtaosong/inoproshop-engineering-mcp/releases/tag/v0.43.5)

<a id="已完成功能main"></a>

## 可以做什么

| 你想做的事 | 支持范围 |
| --- | --- |
| 管理工程 | 打开指定的 `.project`，或在新路径创建最小 AM610 工程。可在 Application 根节点创建文件夹，在根节点与其直接子文件夹之间移动 ST 程序、函数和功能块。默认编辑原路径，可查看编译诊断和保存结果，按要求才比较工程。 |
| 阅读和编写 ST | 读取声明和实现，按名称或文本搜索。可创建根级 ST 程序、函数、功能块、全局变量表（GVL）和限定类型声明。 |
| 查看和编辑变量 | 查声明、源码初值及限定的 ST 静态用法。可编辑普通 BOOL、DINT、TIME 变量及受支持的结构体初始化成员。 |
| 编写方法和属性 | 在普通 ST 功能块中创建 PUBLIC 方法（无返回值或 DINT）和 PUBLIC DINT 属性，支持只读 Get 或读写 Get/Set。 |
| 管理库引用 | 查看已安装库和工程引用，添加指定版本的直接引用，设置或按限定条件清除普通占位符的应用级覆盖。 |
| 配置任务 | 读回任务配置和 PROGRAM 调用，修改已有周期任务的周期和优先级，或新建周期任务。可替换指定位置的 PROGRAM 调用，也可在末尾追加调用。 |
| 检查设备与 I/O | 只读查看设备描述、工程内可读的设备参数和连接器。已有 I/O 映射查询限于已验 AM610 的 `HIGH_SPEED_IO` 连接器 2。 |

各项操作支持的对象和字段见[完整工具表](docs/mcp-scope-status.md#38-项工具的完整对应)。

## 快速开始

1. 准备 Windows、Node.js 22 或以上版本，以及本机合法安装的 InoProShop 1.9.1.6。确认 IDE 能使用所需 Profile、设备描述和库。
2. 下载并解压 ZIP 到一个长期保留的目录。保留包内目录结构，在解压目录打开 PowerShell，安装锁定版本的运行依赖：

   ```powershell
   node --version
   npm.cmd ci --omit=dev --no-audit --no-fund
   ```

3. 选择下列一个客户端接入。首次安装依赖通常需要网络，已有完整 npm 缓存的断网机器可按[离线安装说明](WINDOWS-OFFLINE.md)操作。

### 连接桌面客户端

先备份现有客户端配置，只合并 InoProShop 服务条目。把模板的 `command` 改为本机 `node.exe` 的绝对路径，`args` 指向解压后的 `dist\server.js`，`cwd` 填解压目录。

`INOPRO_EXE` 填 IDE 可执行文件的完整路径。`INOPRO_PROFILE` 只填 IDE 安装目录下 `Profiles` 文件夹中对应的文件名，去掉 `.profile` 后缀，例如 `InoProShop(V1.9.1.6)`。`INOPRO_DATA_DIR` 用于保存工程登记和操作记录。首次使用请选择持久可写的目录，已有用户沿用原登记目录。

| 客户端 | 配置位置和操作 |
| --- | --- |
| DeepSeek Harness 桌面（已验 0.2.1-rc.5） | 将 [DSH 模板](config/dsh.example.patch.yml)的条目合并到 `%USERPROFILE%\.dsh\profiles\desktop\cordis.patch.yml`。已有 `mcp-inoproshop` 时更新该条目。`maxInstructionBytes` 保持 65536，与 `transport` 同级。修改配置后，先处理在办工程和未发送的输入，再正常退出并重新启动 DSH。 |
| Codex 桌面 | 在受信任的 Windows 项目中，将 [Codex 模板](config/codex-project.example.toml)的 `mcp_servers.inoproshop` 条目合并到项目的 `.codex/config.toml`，从该项目打开新聊天。 |

在新聊天中输入：“只调用一次 `environment_inspect`，报告实际服务版本，不打开工程。”应读到 `0.43.5`。工具数量从客户端工具清单核对。同一登记目录一次只由一个客户端的工程服务占用，切换前先正常结束原会话。

## 直接用自然语言操作

无需预先打开 IDE。MCP 会启动自己的实例，不接管手动打开的 IDE。将示例路径和对象名换成自己的。前两例使用已有工程，第三例的目标文件必须尚不存在。

**只读解释变量**

> 只读查看 `D:\PLC\Demo.project` 中 PLC_PRG 的 DelayTime。给出它的声明类型和源码中的显式初值。如果没有显式初值，请直接说明。不修改、编译或保存工程。

**继续修改现有工程并按要求编译**

> 以 resident 模式打开 `D:\PLC\Demo.project`，读回 Application 根程序 PLC_PRG 的声明和实现。只在实现末尾新增一行注释 `(* 离线调试标记 *)`，已有这行就保留原文。实际修改后自动保存回原路径，独立读回，再编译当前 Application。报告错误和警告，保持工程打开。

**新建并验证最小 AM610 工程**

> 使用 batch 模式，在 `D:\PLC\Demo_AM610.project` 原生新建最小 AM610 工程。若文件已存在就停止。编译、保存、关闭重开并读回 PLC_PRG，按需要复编保存版本。报告最终文件路径、错误和警告。

### 连续编辑时，什么时候会保存？

显式以 `resident` 打开后，可以在同一工程中连续列出对象、读源码。写入范围限于两种操作：修改 Application 根节点下普通 ST 程序、函数或功能块的实现区，或给根节点下的普通非空 STRUCT 新增一个无初值的 BOOL、DINT 或 TIME 字段。每次实际修改经读回核对后**自动保存回原路径，并保持工程打开**。这次保存会提交工程当时的全部未保存内容，包括用户此前的手动修改。

只读、无修改或单独编译均不保存。驻留编译按明确请求在当前内存工程上执行，关闭工程及如何处理未保存内容由用户决定。其他工程工具使用默认的 `batch` 模式，部分写操作会保存并重开核对。批处理正常完成后会关闭自己的临时 IDE。

## 能力与验证边界

- 工程操作仍在运行时，等待并查询原操作。遇到占用、版本冲突或结果不明（`unknown`）时先停下，保留现场，不重发写入、不换登记目录。
- 尚未提供设备添加、设备参数写入、I/O 映射写入、EtherCAT PDO 查询或编辑，以及任务调用移除或重排。
- 支持范围限于离线工程。PLC 连接、在线值、下载、运行和仿真尚未提供。源码初值、配置周期和编译结果均不能证明现场运行效果。

两款桌面客户端实际覆盖的修改与编译流程见[桌面验收说明](docs/desktop-release-acceptance-0435.md)。

## 更多文档

[Windows 安装指南](WINDOWS-OFFLINE.md) · [变量编辑](docs/variable-edit.md) · [任务配置](docs/task-config.md) · [I/O 映射只读查询](docs/io-mapping-inspect.md) · [历史 README](docs/readme-history-20261202.md)
