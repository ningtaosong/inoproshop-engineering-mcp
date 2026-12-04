# 常驻工程对象组织（0.56.0 候选）

在同一打开的工程中，先用 `project_structure` 查询原生树，再按 GUID 创建文件夹或移动 ST POU。旧批处理的范围和保存重开行为见 [S3 对象组织](object-organize.md)。

| 操作 | 身份和版本 | 写入效果 |
| --- | --- | --- |
| `project_structure` | 工程 GUID；续页使用原页的 `version`、相同上限和实际 `nextOffset` | 同句柄读取。续页核对当前工程状态和磁盘后读取原清单，不保存 |
| `folder_create` | 选定 Application 的 GUID 同时作为父节点；当前 `organizationVersions[applicationId]` 和 `diskHash` | 在根下创建一个原生文件夹，核对唯一新增 GUID、类型及父链后保存一次 |
| `object_move` | 同一 Application 的 POU、原父和目标父 GUID；当前组织版本和磁盘哈希 | 在根与直接原生文件夹之间移动，经全树核对后保存一次。原位置返回 `noOp`，原生移动与保存均为零次 |

当结构采集截断、原生字段覆盖不完整，或指定 Application 的组织版本读取失败时，该清单不能用于写入。分页与组织版本各自绑定其证据。每次实际写入后工程保持打开，按明确要求编译当前内存。

可移动普通 ST PROGRAM、FUNCTION 和 FUNCTION_BLOCK。功能块可以随同既有的受支持直接 PUBLIC Method 以及 PUBLIC DINT Property/Get/Set 一起移动。移动只改变指定对象的直接父节点和该子树的绝对路径，其余 GUID、相对父链、声明、实现、任务调用顺序和原库引用均按同句柄快照核对。

移入直接文件夹后，`object_list`、`object_read` 和 `code_apply_change` 按原 GUID 识别已有对象。普通 POU 只改实现，Method 与属性访问器沿用各自的身份、版本及声明约束。变量编辑、GVL/DUT、根对象创建及新建 Method/Property 继续要求原有根位置。嵌套目录、目录间直接移动、跨应用、任意重排和删除均在本项范围之外。

当前为离线候选阶段，真实工程派发须先完成固定构建、来源及驱动复核。
