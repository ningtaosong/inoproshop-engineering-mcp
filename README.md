# InoProShop Engineering MCP

在 Codex 或 DeepSeek Harness 桌面聊天中，用中文让本机 InoProShop 打开指定工程、解释 ST 源码、修改程序并离线编译。

**v0.43.5 Windows 限定离线版 · 38 项工具**　[下载 ZIP](https://github.com/ningtaosong/inoproshop-engineering-mcp/releases/download/v0.43.5/InoProShop-MCP-0.43.5-Windows-offline.zip) · [SHA-256 校验文件](https://github.com/ningtaosong/inoproshop-engineering-mcp/releases/download/v0.43.5/InoProShop-MCP-0.43.5-Windows-offline.zip.sha256) · [发布说明](https://github.com/ningtaosong/inoproshop-engineering-mcp/releases/tag/v0.43.5)

main 当前为 0.65.0 候选版，共 38 项工具。常驻工程可用 `library_placeholder_clear` 清除已验 AM610 组合中 `#CAA Mathematics` 的应用级显式覆盖。两份独立工程各清除一次原有的 3.5.7.0 显式覆盖，自动保存一次，并保持打开供读回和显式编译。IDE 在这两次验收中均报告有效解析为 3.5.11.0，来源为“设备解析”。[清除条件与两端验收](docs/resident-library-placeholder-clear-0650.md)

在常驻工程中，`library_placeholder_resolve` 可为当前 Application 已有的普通、非系统、非托管库占位符设置应用级显式覆盖。先用 `library_inspect` 翻到包含目标引用的页，再用 `library_catalog` 核准已安装的目标版本。实际设置后自动保存一次，工程保持打开。两份 AM610 工程均已将 `#CAA Mathematics` 从 3.5.7.0 切换至 3.5.11.0。直接 MCP 刷新查询后再次指定相同显式覆盖，设置和保存次数均为零。[占位符覆盖与两端验收](docs/resident-library-placeholder-resolve-0640.md)

在常驻工程中，可用 `library_reference_add` 将本机已安装库的指定版本添加为当前 Application 的直接引用。添加后自动保存到原路径一次，工程保持打开。重新查询后确认已有完全相同的引用时，重复请求的添加和保存次数均为零。[添加直接引用与两端验收](docs/resident-library-reference-add-0630.md)

在已打开的工程中，可用 `library_catalog` 过滤本机已安装库、翻页，并按条目身份读取指定版本的详情。直接 MCP 和 DSH CLI 分别查询了含 1012 条记录的本机仓库，两次查询均为零修改、零保存、零编译。[本机已安装库目录查询与验收](docs/resident-library-catalog-0620.md)

在已打开的工程中，可用 `library_inspect` 分页查看当前 Application 各库管理器的直接引用，并按同一清单版本读取字段原文。两份 AM610 工程各实读 17 条直接引用，均核对了 `#IoStandard` 的解析说明“设备解析”，全程零修改、零保存、零编译。[常驻库查询与两端验收](docs/resident-library-inspect-0610.md)

在已验 AM610 工程中，常驻模式还可将已有普通周期任务的一条调用原位替换为同一 Application 的另一个根级 ST PROGRAM。替换保留该行备注、相邻调用及任务配置，自动保存原路径一次，并保持工程打开。[原位替换范围与两端验收](docs/resident-task-call-replace-0600.md)

在已打开的 AM610 工程中，可在选定 Application 的任务配置下创建普通周期任务，并绑定同一 Application 已有的根级 ST PROGRAM 作为唯一首调用。周期为 1 至 60000 整数毫秒，优先级和看门狗保留工厂默认值。常驻工程也可查询任务配置，修改已有周期任务的周期或优先级。省略的字段保持原值，实际修改经读回后自动保存原路径一次，工程保持打开。同值请求不会写入或保存。周期与优先级均为配置值，实际运行情况需另行观测。[周期任务创建与两端验收](docs/resident-task-create-0580.md) · [已有周期任务配置](docs/resident-task-config-0570.md)

常驻工程还可分页查看原生树，在 Application 根创建文件夹，并在根与直接文件夹之间移动普通 ST 程序、函数和功能块。移入后可按原 GUID 读改已有 POU 的实现、Method 和属性访问器源码。[对象组织范围与验收](docs/resident-object-organize-0560.md) · [可写属性](docs/resident-property-set-0550.md) · [只读属性与重开条件](docs/resident-property-get-0541.md) · [PUBLIC 方法](docs/resident-method-0530.md)

在常驻工程的 Application 根下，`declaration_create` 可创建全局变量表、普通结构体、普通枚举和一维定长 DINT 数组；`pou_create` 可创建 ST 程序、功能块和函数。每次创建自动保存到原路径，工程保持打开。[声明创建范围及验收](docs/resident-declaration-create-0520.md) · [ST POU 创建](docs/resident-pou-create-0510.md)

常驻工程可新增带初值的普通变量，也可修改或补写变量初值。在根 GVL 的非空具名结构体初值中，可替换已赋值的直接成员，也可给缺少显式值的已有字段补值，例如给 `ConfigCount.Count` 补上 `17`。下方安装步骤对应已发布的 v0.43.5。[成员替换范围](docs/resident-set-member-initializer-0490.md) · [成员补写与验收边界](docs/resident-add-member-initializer-0500.md)

对于根普通 ST POU 的普通 VAR 和根 GVL 的 VAR_GLOBAL，已有显式初值的 BOOL、DINT、TIME 单变量还可同时修改类型与初值。[类型同步修改验收](docs/resident-variable-set-type-0480.md)

变量新增、替换初值和补写初值也支持根级普通 ST 功能块已有的输入、输出区，目标功能块须无子对象。[变量编辑说明](docs/variable-edit.md) · [0.47.0 两端验收](docs/resident-fb-interface-0470.md#真实工程结果)

[快速开始](#快速开始) · [自然语言示例](#直接用自然语言操作) · [38 项工具列表](#工具列表)

<a id="已完成功能main"></a>

## 可以做什么

| 你想做的事 | 支持范围 |
| --- | --- |
| 管理工程 | 打开指定的 `.project`，或在新路径创建最小 AM610 工程。可在 Application 根节点创建文件夹，在根节点与其直接子文件夹之间移动 ST 程序、函数和功能块。默认编辑原路径，可查看编译诊断和保存结果，按要求才比较工程。 |
| 阅读和编写 ST | 读取声明和实现，按名称或文本搜索。可创建根级 ST 程序、函数、功能块、全局变量表（GVL）和限定类型声明。 |
| 查看和编辑变量 | 查声明、源码初值及限定的 ST 静态用法。可编辑普通 BOOL、DINT、TIME 变量及受支持的结构体初始化成员。 |
| 编写方法和属性 | 在 Application 根普通 ST 功能块下创建直接 PUBLIC 方法（无返回值或 DINT）及 PUBLIC DINT 属性。默认创建只读 Get，显式可读写时创建 Get 和 Set。功能块移入 Application 直接文件夹后，常驻模式仍可按原 GUID 读改既有 Method、Get 和 Set。 |
| 管理库引用 | 常驻和批处理均可查询本机已安装库、分页查看工程直接引用及字段原文，还可添加指定版本的直接引用、为已有普通占位符设置应用级覆盖。批处理还支持按限定条件清除该覆盖。 |
| 配置任务 | 常驻工程可读回任务配置和有序 PROGRAM 调用，修改已有周期任务的周期或优先级。常驻和批处理均可在已支持的 AM610 配置下新建普通周期任务并绑定首个根级 ST PROGRAM，也可向已有任务末尾追加调用，或原位替换一条调用并保留备注。替换的新旧程序都须是同一 Application 下可唯一识别的根级 ST PROGRAM。 |
| 检查设备与 I/O | 只读查看设备描述、工程内可读的设备参数和连接器。已有 I/O 映射查询限于已验 AM610 的 `HIGH_SPEED_IO` 连接器 2。 |

## 快速开始

准备 Windows、Node.js 22 或以上版本，以及本机合法安装的 InoProShop 1.9.1.6 和工程所需的设备描述、库。先下载文首的 ZIP，再解压到示例目录 **`D:\InoProShop-MCP\0.43.5`**。打开该目录，应能直接看到 `package-lock.json` 文件和 `dist` 文件夹。

**1. 安装运行依赖。** 在 Windows 开始菜单打开 **Windows PowerShell**，逐行执行：

```powershell
Set-Location -LiteralPath 'D:\InoProShop-MCP\0.43.5'
node --version
(Get-Command node.exe -CommandType Application -ErrorAction Stop).Source
Test-Path -LiteralPath '.\dist\server.js' -PathType Leaf
```

记下输出的 `node.exe` 完整路径。版本应为 v22 或更高，最后一行应为 `True`。确认后，在**这个窗口**执行：

```powershell
npm.cmd ci --omit=dev --no-audit --no-fund
```

首次安装通常需要网络。已准备 npm 缓存的断网机器见[离线安装说明](WINDOWS-OFFLINE.md)。

**2. 找到 IDE 和 Profile。** 右键 InoProShop 快捷方式，在“属性 → 目标”中找到 `InoProShop.exe` 的完整路径。将下面第一行的示例路径改为这个路径，把整段粘贴到 PowerShell：

```powershell
$ide = Get-Item -LiteralPath 'D:\InProShop\CODESYS\Common\InoProShop.exe' -ErrorAction Stop
$ide.FullName
Get-ChildItem -LiteralPath (Join-Path $ide.Directory.Parent.FullName 'Profiles') -Filter '*.profile' -File | Select-Object -ExpandProperty BaseName
```

记下与 1.9.1.6 对应的 Profile 名称，例如 `InoProShop(V1.9.1.6)`。配置示例中的 Node 路径、解压目录、IDE 路径及 Profile 都要与上面的结果一致。首次接入可用 `D:\InoProShop-MCP-Data` 长期保存工程登记和操作记录。以前用过 InoProShop MCP 的人，请把 `INOPRO_DATA_DIR` 填回原登记目录。切换客户端前先正常结束原工程会话，同一登记目录一次只供一个工程服务使用。

### 连接桌面客户端

点开你使用的客户端路线。PowerShell 命令在终端执行。YAML 或 TOML 配置请粘贴到命令打开的记事本文件中，不在终端运行。

<details>
<summary>路线 A · DeepSeek Harness 桌面（已验 0.2.1-rc.5）</summary>

1. 先处理在办工程和未发送的输入，正常退出 DSH。在 PowerShell 执行以下命令。它会在现有配置旁保存一份带日期的 `.bak` 备份，然后用记事本打开配置。

```powershell
$dir = Join-Path $env:USERPROFILE '.dsh\profiles\desktop'
if (-not (Test-Path -LiteralPath $dir -PathType Container)) { throw '请先在 DeepSeek Harness 中完成桌面客户端首次设置，再来配置 MCP。' }
$cfg = Join-Path $dir 'cordis.patch.yml'
if (Test-Path -LiteralPath $cfg -PathType Leaf) {
    Copy-Item -LiteralPath $cfg -Destination "$cfg.$(Get-Date -Format yyyyMMdd-HHmmssfff).bak" -ErrorAction Stop
} else {
    New-Item -ItemType File -Path $cfg -ErrorAction Stop | Out-Null
}
notepad.exe $cfg
```

2. 在记事本中搜索 `mcp-inoproshop`，查看是否已有这个 ID 的服务条目。**没有**时，把下方整段追加在文件末尾，`- insert:` 顶格，保留后续缩进。如果文件仅含空列表 `[]`，可直接用下方内容替换该空列表。**已有**时，只在原条目内按示例更新对应字段，保留其他设置，不要再添加第二条。其他 MCP 和账号条目原样保留。

```yaml
- insert:
    - id: mcp-inoproshop
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: inoproshop
        transport: stdio
        command: 'C:\Program Files\nodejs\node.exe'
        args: ['D:\InoProShop-MCP\0.43.5\dist\server.js']
        cwd: 'D:\InoProShop-MCP\0.43.5'
        env:
          INOPRO_DATA_DIR: 'D:\InoProShop-MCP-Data'
          INOPRO_EXE: 'D:\InProShop\CODESYS\Common\InoProShop.exe'
          INOPRO_PROFILE: 'InoProShop(V1.9.1.6)'
          INOPRO_NO_UI: 'false'
          INOPRO_TIMEOUT_MS: '120000'
          INOPRO_RESPONSE_WAIT_MS: '15000'
        toolCallTimeoutMs: 60000
        failOnStartupError: false
        maxInstructionBytes: 65536
```

3. 核对路径后按 **Ctrl+S** 保存，重新启动 DSH，打开一个新聊天。`maxInstructionBytes` 保持 65536，与 `transport` 对齐。可对照[包内 DSH 模板](config/dsh.example.patch.yml)。

</details>

<details>
<summary>路线 B · Codex 桌面（Windows 项目配置）</summary>

1. 选一个平时在 Codex 中打开的普通工作文件夹，例如 `D:\PLC-Work`。这里的“项目”指这个文件夹，InoProShop 的 `.project` 工程文件可以放在别处。在 PowerShell 执行下面的命令，若使用自己的文件夹，改第一行即可。

```powershell
$dir = Join-Path 'D:\PLC-Work' '.codex'
New-Item -ItemType Directory -Path $dir -Force -ErrorAction Stop | Out-Null
$cfg = Join-Path $dir 'config.toml'
if (Test-Path -LiteralPath $cfg -PathType Leaf) {
    Copy-Item -LiteralPath $cfg -Destination "$cfg.$(Get-Date -Format yyyyMMdd-HHmmssfff).bak" -ErrorAction Stop
} else {
    New-Item -ItemType File -Path $cfg -ErrorAction Stop | Out-Null
}
notepad.exe $cfg
```

2. 在记事本中查找 `[mcp_servers.inoproshop]`。首次添加时，将下面两个小节一起粘贴到文件末尾。已有同名小节时，就地更新对应项，缺少的小节补在末尾，每个小节只保留一份，其他服务和设置原样保留。

```toml
[mcp_servers.inoproshop]
command = 'C:\Program Files\nodejs\node.exe'
args = ['D:\InoProShop-MCP\0.43.5\dist\server.js']
cwd = 'D:\InoProShop-MCP\0.43.5'
startup_timeout_sec = 30
tool_timeout_sec = 180
enabled = true

[mcp_servers.inoproshop.env]
INOPRO_DATA_DIR = 'D:\InoProShop-MCP-Data'
INOPRO_EXE = 'D:\InProShop\CODESYS\Common\InoProShop.exe'
INOPRO_PROFILE = 'InoProShop(V1.9.1.6)'
INOPRO_NO_UI = 'false'
INOPRO_TIMEOUT_MS = '120000'
INOPRO_RESPONSE_WAIT_MS = '15000'
```

3. 核对路径后按 **Ctrl+S** 保存。在 Windows 版 Codex 中打开并信任上面选定的工作文件夹，从该项目**新建聊天**，使项目配置生效。[包内 Codex 模板](config/codex-project.example.toml) · [Codex 官方配置说明](https://developers.openai.com/codex/mcp/)

</details>

**3. 验证接入。** 在所选客户端的新聊天中发送一次：

> 只调用一次 InoProShop 的 `environment_inspect`，报告实际服务版本，不打开工程。

看到工具调用返回 `0.43.5` 即可继续。要核对数量，请在客户端的工具清单中查看 InoProShop 名下的 38 项工具。

## 直接用自然语言操作

无需预先打开 IDE。MCP 会启动自己的实例，不接管手动打开的 IDE。将示例路径和对象名换成自己的。前两例使用已有工程，第三例的目标文件必须尚不存在。

**只读解释变量**

> 只读查看 `D:\PLC\Demo.project` 中 PLC_PRG 的 DelayTime。给出它的声明类型和源码中的显式初值。如果没有显式初值，请直接说明。不修改、编译或保存工程。

**继续修改现有工程并按要求编译**

> 以 resident 模式打开 `D:\PLC\Demo.project`，读回 Application 根程序 PLC_PRG 的声明和实现。只在实现末尾新增一行注释 `(* 离线调试标记 *)`，已有这行就保留原文。实际修改后自动保存回原路径，独立读回，再编译当前 Application。报告错误和警告，保持工程打开。

**新建并验证最小 AM610 工程**

> 使用 batch 模式，在 `D:\PLC\Demo_AM610.project` 原生新建最小 AM610 工程。若文件已存在就停止。编译、保存、关闭重开并读回 PLC_PRG，按需要复编保存版本。报告最终文件路径、错误和警告。

### 连续编辑时，什么时候会保存？

从 0.44.0 起，常驻工程支持修改变量已有的 BOOL、DINT 或 TIME 显式初值。目标须是唯一的单变量声明，位于 Application 根下无子对象的普通 ST 程序、函数或功能块的 VAR，或根全局变量表的普通 VAR_GLOBAL。真实验收覆盖 PROGRAM 和根 GVL；FUNCTION 和 FUNCTION_BLOCK 的局部变量已有离线测试。[范围与验收](docs/resident-initializer-0440.md#整合候选的真实验收)

0.45.0 另支持给上述作用域内尚无显式初值的变量补值，例如把 `Delay : TIME;` 改为 `Delay : TIME := T#8s;`。直接 MCP 已覆盖根 PROGRAM 和根 GVL 中的三种类型，DSH CLI 模型也已完成一次 TIME 补值、自动保存和内存编译。[候选版工程验收](docs/resident-add-initializer-0450.md#真实工程结果)

0.46.0 可以在同一普通声明块内新增带字面初值的 BOOL、DINT 或 TIME 变量，例如 `RetryLimit : DINT := 3;`。名称须尚未使用。编辑后会自动保存当前工程，保持打开；需要编译时请明确提出。[新增变量的范围与验收](docs/resident-variable-add-0460.md#真实工程结果)

显式以 `resident` 打开后，可以在同一工程中连续列出对象、读源码。v0.43.5 支持两种写入：修改 Application 根节点下普通 ST 程序、函数或功能块的实现区，或给根节点下的普通非空 STRUCT 新增一个无初值的 BOOL、DINT 或 TIME 字段。每次实际修改经读回核对后**自动保存回原路径，并保持工程打开**。这次保存会提交工程当时的全部未保存内容，包括用户此前的手动修改。

只读、无修改或单独编译均不保存。驻留编译按明确请求在当前内存工程上执行，关闭工程及如何处理未保存内容由用户决定。其他工程工具使用默认的 `batch` 模式，部分写操作会保存并重开核对。批处理正常完成后会关闭自己的临时 IDE。

## 工具列表

在聊天中直接描述需求即可。以下名称可用于核对客户端提供的工具或查看调用记录。驻留（`resident`）工程支持的操作见[连续编辑说明](#连续编辑时什么时候会保存)，各工具的详细限制见[范围说明](docs/mcp-scope-status.md#38-项工具的完整对应)。

| 类别 | 工具 | 用途 |
| --- | --- | --- |
| 环境与会话 | `environment_inspect` | 查看实际服务版本、本机 IDE 路径与环境验证状态。 |
| 环境与会话 | `session_status` | 查看当前受管理的工程、Application 和未完成的请求。 |
| 环境与会话 | `operation_status` | 按操作或请求编号查询原操作的进度和结果。 |
| 工程 | `project_list` | 列出已登记工程的实际路径、所选 Application 和最近确认的状态。 |
| 工程 | `project_create` | 在尚不存在的路径新建最小 AM610 工程，含 PLC_PRG 和调用它的 MainTask。 |
| 工程 | `project_open` | 直接打开指定路径的工程，可显式选择驻留模式连续操作。 |
| 工程 | `project_open_copy` | 旧副本接口，明确要求使用副本时创建或复用已登记的工作副本。 |
| 工程 | `project_activate` | 在已登记工程之间切换当前操作目标。 |
| 工程 | `project_build` | 离线编译并返回诊断，驻留模式编译当前内存中的 Application。 |
| 工程 | `project_save` | 在批处理模式保存工程，关闭并重新打开文件核对结果。 |
| 工程 | `project_compare` | 按要求采集并比较两次记录中的源码和可读任务配置。 |
| 源码与对象 | `project_structure` | 查看原生工程树中的对象路径、身份和父子关系。 |
| 源码与对象 | `folder_create` | 在 Application 根节点创建原生文件夹。 |
| 源码与对象 | `object_move` | 在同一 Application 根节点与其直接子文件夹之间移动受支持的 ST 程序、函数或功能块。 |
| 源码与对象 | `object_list` | 分页列出可读取的 ST 对象，以路径和身份定位目标。 |
| 源码与对象 | `object_read` | 读取指定对象的声明、可用的实现及内容版本。 |
| 源码与对象 | `project_search` | 在名称或源码中查找字面文本，也可在声明和实现中按完整标识符词元搜索。 |
| 源码与对象 | `pou_create` | 在 Application 根节点创建 ST 程序、函数或功能块，新程序需要另行绑定任务。 |
| 源码与对象 | `declaration_create` | 创建根级全局变量表、结构体、普通枚举或限定的一维定长 DINT 数组类型。 |
| 源码与对象 | `method_create` | 在普通 ST 功能块中创建 PUBLIC 方法，可无返回值或返回 DINT。 |
| 源码与对象 | `property_create` | 在普通 ST 功能块中创建 PUBLIC DINT 属性，可选只读 Get 或读写 Get/Set。 |
| 源码与对象 | `code_apply_change` | 按已读版本修改源码。常驻模式支持 Application 根或直接文件夹中受支持的普通 ST POU 实现区，以及既有 Method、Get 和 Set 的限定源码编辑。 |
| 变量 | `variable_inspect` | 从源码定位变量声明、类型、显式初值及具名聚合初始化的直接成员。 |
| 变量 | `variable_usages` | 查询指定声明在普通 ST 程序简单赋值中的静态用法，结果限于已检查且受支持的源码。 |
| 变量 | `variable_edit` | 批处理可新增普通变量、修改限定类型，或编辑变量和聚合成员的显式初值。驻留模式可为根级普通非空 STRUCT 增加一个无初值的 BOOL、DINT 或 TIME 字段。main 的 0.47.0 支持普通变量新增、初值替换和补写，范围含根级无子对象普通 ST 功能块已有的唯一普通输入、输出区。 |
| 库 | `library_catalog` | 在常驻或批处理模式下过滤本机已安装库、分页查看结果，并按条目身份读取指定版本的详情。 |
| 库 | `library_inspect` | 在常驻或批处理模式下分页查看工程直接引用，分别读取占位符的默认声明、显式覆盖和当前有效解析。 |
| 库 | `library_reference_add` | 将本机已安装库的指定版本添加为当前 Application 的直接引用。 |
| 库 | `library_placeholder_resolve` | 为已有普通占位符设置应用级显式覆盖，指定要解析到的库版本。 |
| 库 | `library_placeholder_clear` | 在已验 AM610 的 [CAA Mathematics 版本组合](docs/library-placeholder-clear.md)中清除应用级覆盖，保留占位符和默认声明。 |
| 任务 | `task_inspect` | 读回任务的周期、优先级、看门狗配置，以及按调用顺序排列的 PROGRAM。 |
| 任务 | `task_config_update` | 修改已有周期任务的周期、优先级或两者。 |
| 任务 | `task_create` | 在已验 AM610 上新建周期任务，并绑定同一 Application 中已有的根级 ST PROGRAM。 |
| 任务 | `task_call_append` | 在已验 AM610 周期任务的末尾追加一个已有根级 ST PROGRAM 调用。 |
| 任务 | `task_call_replace` | 替换已验 AM610 周期任务中指定位置的 PROGRAM 调用，保留该行备注及其他调用的顺序。 |
| 设备与 I/O | `device_catalog` | 查询本机已安装的设备描述、型号及描述版本。 |
| 设备与 I/O | `device_inspect` | 只读查看工程中指定设备的身份、连接器和可读取的离线参数。 |
| 设备与 I/O | `io_mapping_inspect` | 只读查询已验 AM610 的 HIGH_SPEED_IO 连接器 2 的通道及已有映射。 |

## 能力与验证边界

- 工程操作仍在运行时，等待并查询原操作。遇到占用、版本冲突或结果不明（`unknown`）时先停下，保留现场，不重发写入、不换登记目录。
- 尚未提供设备添加、设备参数写入、I/O 映射写入、EtherCAT PDO 查询或编辑，以及任务调用移除或重排。
- 支持范围限于离线工程。PLC 连接、在线值、下载、运行和仿真尚未提供。源码初值、配置周期和编译结果均不能证明现场运行效果。

两款桌面客户端实际覆盖的修改与编译流程见[桌面验收说明](docs/desktop-release-acceptance-0435.md)。

## 更多文档

[Windows 安装指南](WINDOWS-OFFLINE.md) · [变量编辑](docs/variable-edit.md) · [任务配置](docs/task-config.md) · [I/O 映射只读查询](docs/io-mapping-inspect.md) · [历史 README](docs/readme-history-20261202.md)
