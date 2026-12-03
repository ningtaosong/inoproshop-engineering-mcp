# 常驻工程新增普通变量 · 0.46.0 候选

在自己的常驻工程中，`variable_edit(action=add)` 可以把一条带初值的 BOOL、DINT 或 TIME 声明插入普通声明块。目标可以是 Application 根下无子对象的原生 ST PROGRAM、FUNCTION、FUNCTION_BLOCK 的普通 VAR，或根 GVL 的普通 VAR_GLOBAL。用当前完整读回中的版本提交修改，服务核对名称与声明块，读回成功后自动保存原路径一次，保留工程句柄。重查同一请求返回原结果。接口区和特殊声明的限制见[变量编辑说明](variable-edit.md)。

## 离线证据归属

| 对象 | 核对结果 |
| --- | --- |
| 历史契约投影 `397844a23d514076fe43f4ddf2290803e68a1ecf` | 四个不同的旧测试分别涉及 0.38、0.41.1、FB 接口和普通初值。首次 0/4，中间 3/4，最后 4/4。仅在对应历史视图中投影后来新增的清单行字段及输入说明。原快照保留。当前清单的严格输出检查 6/6。 |
| 功能实现 `c9e7b6a917c193afe41e07da9478c43e1d483375` | 新增行为的 6 个测试在修复前全部失败，修复后 6/6。工作树的常驻相关组 288 通过、1 条既有条件跳过；规划和契约定向 7/7。独立临时目录的结果保留各自归属，默认环境原有 200 ms 性能限制仍在。 |
| 同提交独立固定构建 | 构建、类型检查通过。固定目录的 Node 定向 18/18；批处理相关组 233/233。523 份受版本管理的文件与 Git 一致，94 份编译物逐文件核对。对照 0.45.0，38 项工具在两种 JSON Schema 方言下的输入、输出契约均一致。含客户端标题的指令为 65,126 字节，上限 65,536。 |
| 原生脚本离线执行 | IronPython 2.7.7.0 编译两份完整桥接模块。标量用例 10/10，既有 STRUCT 用例 14/14；在中文、非 BMP 字符及 CRLF 原文上，固定 Node 给出的 UTF-16 位置 82、74 均在 IronPython 替身中精确插入。首次使用 PowerShell Core 承载时在引擎初始化阶段报编码页错误，随后使用本机 Windows PowerShell 的 .NET Framework 宿主完成验证。 |

新增声明紧靠原 `END_VAR` 行之前，沿用该位置的行尾、现有缩进。离线用例核对了同名及函数返回名冲突、重复或带修饰声明块、陈旧版本写前零派发、重复请求零重写，以及写后或保存证据不完整时保留 unknown。保留旧 `set-initializer` 的同值行为、`add-initializer` 的已有值拒绝和批处理的接口区范围。

## 真实验收准备

两份夹具各取自 0.45 验收中正常关闭的对应保存文件。以当时的最终原生读回、进程创建身份和退出回执绑定来源，再核对当前磁盘哈希。下表记录准备阶段的计划，执行结果另行记录。

| | 直接 MCP | 单次 DSH CLI |
| --- | --- | --- |
| 来源 | `D:\InoPro-ResidentAddInitializer-0450\mcp\AM610_Scalar.project` | `D:\InoPro-ResidentAddInitializer-0450\dsh\AM610_Scalar.project` |
| 来源 SHA-256 | `1ff5546c43c41f35f4d7f3eea836fd53f2568a87922830580f3e084f0e8fa3b2` | `1da903330378efc07af2f5291bff85848d67e5423cf91562a7221c266d86e9d2` |
| 新目标 | `D:\InoPro-ResidentVariableAdd-0460\mcp\AM610_VariableAdd.project` | `D:\InoPro-ResidentVariableAdd-0460\dsh\AM610_VariableAdd.project` |
| 新增内容 | PLC_PRG 新增 LocalTrialReady（BOOL TRUE）、LocalTrialCount（DINT 23）、LocalTrialDelay（TIME T#9s）；GVL_Edit 新增 TrialReady（BOOL FALSE）、TrialCount（DINT -23）、TrialDelay（TIME T#7s）。 | PLC_PRG 新增 `CliRetryDelay : TIME := T#8s;`。 |

每次新增使用该对象最新读回，核对只有授权行改变、一次自动保存及独立读回。最后明确编译一次，再读回并核对保存文件。编译证据对应当前句柄；独立进程重开复编及 PLC 运行另需证据。发生冲突、unknown、额外变化或异常退出时停止，保留首次结果。两份测试实例的关闭条件为自动保存与最终文件核对通过，且保存后的内存变化可以归于已核对的编译。两端串行使用原登记目录。
