# 0.43.5 桌面接入验收

2026-12-02，在同一台 Windows 机器上串行核对两端。固定产品来自 `0baa26c3fe1557c012865275d297cb9959dc0234`，候选版 0.43.5，共 38 项工具。两端使用原工程登记目录。测试前按用户授权将旧 IDE 不保存正常关闭，原 IDE、控制器、SDK 和服务的退出码均为 0。

| 客户端 | 实际结果 | 证据边界 |
| --- | --- | --- |
| 日常 DeepSeek Harness 0.2.1-rc.5 | 一次正常启动在欢迎页报告 `desktop welcome: Web authentication failed`。未进入聊天，业务任务为 0 次。 | 本次未取得正式 MCP 初始化或工具清单。日志未给出 HTTP 状态和响应方身份。选择 Exit 后复查已无宿主或工程服务，退出码缺证。另一安装版 DSH Desktop 2.0.2 未启动。 |
| Codex 桌面 26.1120.6357.0 | 一个新项目聊天实际调用 `environment_inspect`、`session_status`、`project_list`、`project_open`、两次 `operation_status`、`object_list` 和两次 `object_read`。服务返回 0.43.5。 | 两次状态查询均对应本次打开工程的原操作。聊天记录可核对九次调用；正式初始化正文、完整清单及模型是否收齐 38 项工具缺证。 |

Codex 访问指定的独立 AM610 工程。打开、列举和两次读取的原生请求均成功，顺序为 1 至 4，对应同一 IDE 实例及工程句柄 0。读回的 `ST_EditConfig` 含 `Enable : BOOL`、`Count : DINT` 和 `DelayTime : TIME`，三个字段均无显式初值。`PLC_PRG` 的 VAR 区为空，实现原文为空字符串。

工程保持打开。四份原生回执记录的保存、编译、关闭和退出次数均为 0。主文件前后 SHA-256 均为 `1b1f1823f224adcbaadde7286297c71c0d94dd3e4f8f13916142a7fe8c2318d3`。已有 `.projectbackup` 字节保持、修改时间变化，另新增 59 字节的 `.~u` 占用标记。

**发布条件尚未满足。** 日常 DSH 桌面接入仍受阻。本次只验证 Codex 桌面的指定只读场景；两端的连续修改、自动保存及明确编译均待验，PLC 运行与链接点击也未验证。此前 CLI 的保存与编译记录保留原版本归属。[配置与使用](getting-started.md) · [历史两轮自动保存](dsh-resident-autosave-704009a.md) · [0.43.0 编译记录](0430-merge-closeout.md)
