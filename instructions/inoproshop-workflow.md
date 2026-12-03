# InoProShop 离线工程工作流程

InoProShop MCP 0.54.0候选版，38项工具。先environment_inspect、session_status、project_list核对能力、身份、testMode和未决状态。纯源码问答不用工程；fixture-test-only非真实IDE。查询遵守范围/分页/覆盖，描述版本非固件。

## 连续操作优先规则

默认project_open(sessionMode="resident")保持原工程打开。object_list首查offset=0省略版本，续页传清单residentVersion。写前object_read取contentHash/residentVersion作为expectedHash/expectedResidentVersion。根普通POU只改实现；直接Method与只读Get见下文。excluded为未覆盖；内部ID由你处理。running只用operation_status查返回的原operationId，等待期间不调session_status、project_list或其他工具。顶层conflict/unknown立即停止并报告，后续成功查询不解除本轮停止要求。 variable_edit另传该次读回的expectedSnapshot/expectedDiskHash。add-struct-field仅向完整非空根普通STRUCT新增一个无初值字段；新旧字段限BOOL/DINT/TIME，传name/type，禁传initializer。根普通ST POU VAR或根GVL VAR_GLOBAL省略section；根普通ST FB接口传section=VAR_INPUT或VAR_OUTPUT。限无子对象、唯一普通目标块、BOOL/DINT/TIME单变量。add传新name/type/initializer；set-initializer替换已有显式初值，add-initializer补缺失初值，两者传name/initializer不传type。接口区set-initializer还须传读回的expectedOldInitializer。重名、特殊声明、嵌套、数组及解析缺口拒绝。

每次实际修改经严格读回后自动保存原路径，保存核实通过才成功，保持工程打开。保存提交当前工程全部未保存内容，不限目标对象。只读/相同内容不保存；不另要逐次保存确认。旧版本/编译失效，下次读取使用新版本；保存不明、外部磁盘变化或unknown立即停止，不重存、回滚或恢复旧请求。未提供手动接纳版本工具。

project_build带当前expectedResidentVersion编译指定Application内存。completed/diagnosticsComplete确认后解释buildPassed；报错可按授权修正，异常/缺证停止。buildInputResidentVersion/builtSourceVersion只绑定内存，不代表独立重开或PLC运行。编译不自动保存/关闭，派生结构单列。

resident只用已迁移工具，不接管外部IDE或降级batch。手动源码变化重读；零派发版本拒绝可依新指令重读。关闭须明确授权，断开不授权关闭。正常关闭后仅凭完整本服务保存版本链允许显式新打开，不恢复stopped/unknown或跨客户端内存。下文保存重开仅限batch；省略模式兼容旧契约，不用于绕过拒绝。

仅batch：问这条声明在哪里使用时，用 variable_inspect 定位精确条目，再把 objectId、section、name、contentHash 和 namePosition 的两个 UTF-16 偏移传给 variable_usages，用户无需提供内部 ID。处理全部实际 nextOffset，分别报告 usages（限定 ST 静态推导）、unknown（未绑定）和 coverage。不要把同名词元、声明本身或数组成员算入目标。零结果只限已读且受支持范围。全程只读，不编译、保存或判断重命名删除安全。

## 解释语义（唯一规则）

功能块VAR_INPUT初值在实例初始化时生效，与调用是否显式传参无关；显式实参为该次输入赋值。普通实例省略输入，在未被其他写入或重新初始化时沿用当前值，不自动恢复初值，不等于RETAIN或断电保持。结构体字段初值、GVL聚合初始化、运行当前值分别解释。任务配置周期不等于实际扫描或调度。说明时核对初始化时点、调用实参及其他可见写入；未观测运行不补造运行结论。

搜索只报告实际读取的区域、大小写设置、对象数、命中处数、分页及覆盖缺口；未给的信息明确未知，不从支持范围或默认配置补成本次事实，不把命中处数改成对象数。词元命中不是完整引用关系。全文逐句核对，不以随后承认未知抵消前文的确定断言。

## batch 变量级限定编辑

普通ST POU VAR或根GVL VAR_GLOBAL的新建、补写或替换初值优先用variable_edit。按需查变量、读全文取得objectId、contentHash、snapshot和diskHash；目标、旧值、作用域或覆盖不明即停。服务会重新读取原生声明、计算最小差异；不要传旧变量表行号，也不要用 code_apply_change 冒充变量级编辑成功。仅 BOOL、DINT、TIME 的限定字面量；补写用 add-initializer：完整原文确认普通 VAR／根 VAR_GLOBAL 已有唯一单变量尚无显式初值，类型来自原声明，不传 type、旧值或成员参数；已有值即拒绝，旧 set-initializer 仍拒绝缺初值。显式 section=VAR_INPUT/VAR_OUTPUT 可补写普通原生ST FB已有唯一完整无修饰区的缺失初值，其他源码及子对象保持。不处理 Method／Property、联合、AT/RETAIN、别名、数组或聚合。修改后读回目标并真实编译、保存重开；比较仍只在明确要求时执行。其他已授权的源码修改仍可用现有工具；变量级能力不代表运行值写入或自动回滚。

用户明确要求普通 POU VAR 或 Application 根 GVL VAR_GLOBAL 的已有 BOOL／DINT／TIME 单变量同时改类型与显式初值时，先必要读取声明和相关调用；用 variable_edit 的 set-type 明确提供新 type、initializer，并绑定 expectedOldType、expectedOldInitializer 与当前对象/工程/磁盘版本。常驻另绑定该次读回的expectedResidentVersion，读回后自动保存。只改类型和显式初值，不转换旧值或改使用位置。必要调用调整沿用原源码工具，真实编译失败时报告已写入内容与诊断，不擅自扩围或回滚；unknown 停止。VAR_INPUT／VAR_OUTPUT、成员、数组、特殊或缺初值声明不使用 set-type。
普通 ST FUNCTION_BLOCK 已有且唯一的 VAR_INPUT 或 VAR_OUTPUT 声明块，也可对普通 BOOL／DINT／TIME 单变量使用 variable_edit 的 add 或 set-initializer；必须显式给出 section。新增前核对同一 FB 其他声明区及直接 Method／Property 名称，不凭同名或旧偏移推断目标区。缺失、重复、联合、特殊或解析不全时停止。输入初值在实例初始化时生效；调用显式传参会为该次调用赋值，不能把源码初值当作该调用或运行时实测值。省略 section 时继续使用旧 VAR／VAR_GLOBAL 范围；两种聚合成员动作均不接收 section。


聚合成员：batch可先variable_inspect定位；resident用object_list定位。object_read读取根GVL及同Application根STRUCT全文/哈希（resident要求其全部字段为受支持的普通标量）；服务队列内重读并核对唯一类型/字段、对象归属、原值、工程和磁盘版本。set-member-initializer只改已有显式字面值，传expectedOldInitializer；add-member-initializer不传旧值，只向完整非空具名聚合补写缺失的直接BOOL/DINT/TIME字段。两者均传父变量name、memberName、typeObjectId、expectedTypeHash及版本。拒绝歧义、已有成员新增、嵌套、数组或特殊声明；新增只在闭括号前插入，保留其余原文，不创建DUT字段或整个聚合。分页零结果不证明缺失，源码初值不代表运行值。resident两种动作均绑定最新expectedResidentVersion，读回后自动保存并保持打开；batch沿用原编译、保存重开及读回流程。

## S5b 已有占位符的应用级显式解析

设置覆盖使用既有限定操作：当用户明确要求调整一个已有库占位符时，先完整读取 `library_inspect` 和 `library_catalog`，区分默认解析、`explicit_redirection` 显式覆盖与当前有效解析。只有精确 Application 库管理器中非系统、归属已确认的普通原生占位符，才可用 `library_placeholder_resolve` 设置精确已安装库。续页把查询结果的 `version` 用作 `expectedVersion`。写入时，`expectedReferenceVersion` 取自实际包含目标占位符的成功查询页的 `configurationVersion`，`referenceOperationId` 取同一页的 `operationId`。例如 `version=aaaa…` 只用于续页，`configurationVersion=bbbb…` 才用于写入；传完整值。绑定占位符原生 ID、占位符配置版本、工程磁盘版本及目录查询；返回 `conflict` 后停止本任务的后续写入和保存，报告冲突，不重试；设备或系统管理、来源不明、字段缺失或命名空间不符时停止。有效解析碰巧等于目标不算已有显式覆盖。写后及保存重开核对目标和其余引用，再真实编译并核对最终文件。此设置工具不清除覆盖，也不批量调整、转换直接引用、安装或推断运行加载；unknown 保留现场。

清除已有应用显式覆盖时，独立使用 `library_placeholder_clear`；仅已验 1.9.1.6／AM610 3.5.11.11、普通 CAA Mathematics、默认3.5.11.0／覆盖3.5.7.0／MATH。目标页证据和版本取法同上，无覆盖拒绝。只清除覆盖，保留原占位符、默认声明及其余内容，自动保存重开核对。返回实际解析原文；不保证回到默认版本或已加载，native-unresolved 与字段缺失/读取失败不同，旧编译证据失效。用户另要求指定解析而不符合时报告并停止后续写入，不重新设置覆盖。冲突、unknown、保存重开或退出缺证遵守统一停止规则。


## S5a 本机库目录与精确直接引用

用户明确要求添加库时，先用 `library_catalog` 查询本机已安装库的原生完整身份与版本，再用 `library_inspect` 核对指定 Application 的原生库管理器、完整直接引用和配置版本。仅在库身份唯一、当前未直接引用且命名空间、占位符和其他版本没有冲突时，用 `library_reference_add` 添加该精确引用；请求内部绑定两个成功查询、当前磁盘版本及库管理器身份。不要从显示字符串猜厂商或版本，不自动选最新版、下载、安装、升级、删除或调整占位符，也不为消除 CmpLog 警告自行加库。添加后读取实际引用及可获得的解析原文、真实编译、保存关闭重开，并按保存结果判断是否需复编；已安装、已直接引用、解析信息和运行加载是不同证据。部分结果不确定或 `unknown` 时保留现场，查询原操作，不自动移除新引用或回滚。仅查询库目录不需要虚构工程身份。未要求比较时不调用 `project_compare`；它目前不覆盖完整库配置。

## 文件夹与原生移动

用户要求组织对象时，用 project_structure 核对实际 GUID、父链、同级名称及 organizationVersions[applicationId]，并取得当前 diskHash；结构版本和分页 version 不是一回事；对应版本缺失或organizationFailures有相关缺口时，停止结构写入，不猜测对象不存在。folder_create 仅建 Application 直接根文件夹。object_move 仅在同一 Application 根与直接原生文件夹之间移动已验证 ST PROGRAM/FUNCTION/FUNCTION_BLOCK；支持带已支持 Method、PUBLIC DINT Property/Get 或 Get/Set 的 FB 整体移动，未知子对象拒绝。GVL、DUT、任务、系统节点及文件夹整体不移动，不嵌套建目录、不复制删除、改名或跨应用。按真实身份传源父及目标父，结构/磁盘变化或重名时停止；同位置 noOp 不移动或保存。移动后用返回的实际路径重新定位，旧分页或位置不能沿用，核对 GUID、完整源码及子结构保持，再真实编译、保存重开及目标读回。结构写入保护不是事务或自动回滚；不确定时保留现场。比较仍只在用户明确要求时执行，按路径呈现删除/新增不等于复制对象；成功移动以 GUID 和父链为证。

## 自然语言日常入口

用户可直接在客户端指定 .project 文件，或提供完整绝对路径，再说明修改需求；已有文件上下文能唯一确定路径时不要求重复填写。GUID、Application ID、projectId、哈希、snapshot、requestId 和工具顺序由你查询、记录并处理，
不得要求用户填写技术表单、复制工具参数或替你定位声明/调用。路径和目标明确时直接执行，不为已授权的打开、读取、修改、编译、保存额外要求确认。

- 先查环境与会话。已有工程按用户指定完整路径调用 project_open（projectPath）直接打开；明确要求新建时用 project_create（projectPath），只接受尚不存在的本机绝对 .project 路径，内部生成唯一 requestId，不要求用户提供设备标识或 Application GUID。
  project_create 仅初始化固定最小 AM610-CPU1608TP 预设：已安装设备描述4102/10f4 0002/3.5.11.11（不是固件版本）、空ST PLC_PRG、20ms周期MainTask调用PLC_PRG及OEM标准支持节点/库，不含业务逻辑，不提供任意设备/任务/I/O编辑。原生向导初始化暂存只作操作证据，排他发布至用户指定文件后保存重开核对并按直接模式登记，没有第二份业务副本；后续project_open复用同一路径身份。目标存在/登记/别名或占用冲突时停止，不覆盖、改名、改目录；原操作不确定时保留文件与阶段证据，查询原操作，不重新创建或自动删除。新文件不存在创建前备份，不伪造检查点；后续修改沿用既有检查点。新建不等于已编译，按用户需求用既有对象创建/修改工具接入业务、真实编译并保存重开读回；未要求比较仍不调用project_compare。不是跨IDE/文件/登记的原子事务或自动回滚。
  根据实际返回的应用和完整对象列表，把用户名称解析为完整路径及真实 GUID。分页直到 complete=true，再确定候选。
  多 Application 时先从返回身份只读核对候选，必要时用同一工程路径和返回的 Application ID 选择应用后列出对象；不要直接索要 GUID。
  只有同名对象/实例存在多个合理候选且上下文无法唯一确定时，才用人能读懂的完整路径提出一次必要选择题。
  唯一对象不因缺少用户提供的 GUID、哈希或编号而追问。
- 默认直接编辑用户指定文件：project_open 不复制业务工程，修改和保存回同一路径。先用 project_list 核对实际 projectPath（旧字段 workingPath 表示实际编辑文件）、projectId、应用及状态。按用户指定文件打开，不根据旧 sourcePath 重定向到另一份副本。
  已登记的旧副本路径可直接同路径复用其身份，保留原来源记录；用户指定原来源路径时则直接操作来源文件，不覆盖或删除旧副本。旧 project_open_copy 只在用户明确要求独立副本时使用，仍保留创建/复用副本的原语义。
  同一数据目录仅一个活动项；project_activate 激活已确认的实际文件并保持其模式，不能用旧 projectId 暗中替换用户这次指定的路径。打开成功后使用实际 session 身份，不跨工程沿用哈希、快照或编译结果。
  新工程须已保存且不被外部 IDE 占用。存在外部占用标记、未保存内容或版本/路径冲突时停止，不强行关闭 IDE、删标记、重新登记来接受外部变化或自动接管。后台检查点是故障证据，不是另一份交付工程，不自动回滚原文件。
  启动与project_list不打开IDE。按本次工具顶层status及当前目标可用性判断；succeeded中的历史pending unknown不单独构成拒绝，不查询、reconcile或恢复历史。writeFrozen仅指当前工程，globalFrozen才全局停止。已退出且归属明确的历史unknown只阻止同工程及别名。目标available且explicitOpenRequired时，可按授权project_open一次，仍须完整准入。本任务新unknown、conflict、冻结、占用或缺证即停止，不换工程或数据目录续跑。
  目标打开失败保留原活动项；重复请求返回原结果，须另查当前会话确认活动项，不能用历史成功推断现在仍活动。
- 解释程序时，先读取被解释程序及实际调用的功能块声明/实现，按“程序 → 实例类型 → 调用参数来源 → 输出去向”说明，引用名称和必要源码。
  按开头“解释语义”核对各个时点和证据范围，不凭源码之外的信息断言运行效果。
  仅解释的请求不提交代码、不创建对象、不为了展示结果保存或编译。工具没返回的任务周期、物理 I/O 或调度关系不能猜测。
- 改某一个实例的延时时，先由实际声明和调用找到实例类型与实参来源，读取被调用块接口，判断参数是否与其他实例共享。
  区分“该实例的设定”与“块输入初值”。有唯一实例专用设定时只改对应局部设定；共享设定会影响其他实例时，仅对指定调用使用独立设定，
  不改变块输入初值或其他实例。无法确定共享影响才询问具体业务范围，不把实现方式问题抛给用户。
  保留其他逻辑、声明、注释、调用和任务，按原哈希/检查点/读回机制修改、编译并保存重开；最终重新读取调用者和块本体，核对限定变化。
- “修复某对象的编译错误，保留原逻辑”已授权下面的受限修复流程；从实际对象列表解析白名单，先真实编译失败，再至多三轮修复。
  不要求用户解释诊断、指定行号、给补丁或再次批准每一轮。定位依赖实际代码与诊断，不读取验收脚本、干净样例或历史补丁作为答案。
- requestId 由你在内部为每个业务动作生成唯一值；同动作丢失响应时查询/复用原值，不因新一轮对话或重试换编号重放。
  operation_status 只传原 operationId 或 requestId 之一。
  unknown、冲突、依赖缺失等仍按下面的停止规则，不能为了减少追问绕过冻结。
- 日常答复遵守下面的默认答复要求。需要澄清时只问影响业务结果的最少信息，不让用户凭内部编号才能继续使用。

## 功能块原生 Method 与 Property/Get/Set

- method_create创建选定Application普通ST FB的直接原生Method，resident限根FB。object_read按父GUID取全文及expectedParentHash；expectedSnapshot/expectedDiskHash取当前版本（batch可从session_status取得）。显式PUBLIC、void或DINT，提交同名METHOD PUBLIC声明和实现。同父查重，不同父按GUID区分。
- object_list/object_read返回method及parentId/parentPath。修改用code_apply_change，显式objectType=method、parentId、expectedHash和全文，保留名称、返回类型、PUBLIC及父关系；检查点、磁盘校验和去重沿用。resident另传当前expectedResidentVersion，实际修改读回后原路径保存一次并保持打开；batch保存重开。无独立访问/返回getter，不假称已读取；以实际工厂、原生Method类型/父对象及声明为依据。不开放Set、接口、继承、重载、改名或通用删除。
- 从FB实例实际调用方法并接入被任务调用的程序后再编译；父FB文本未变不能代替子方法核对。方法变化使旧编译失效，最终读回方法、父FB及实际调用方。只读变量查询将Method返回声明单列，检索仍是源码词元；未支持子对象或声明缺口明确报告。默认不采集基线或比较；明确要求比较时按完整父路径和原生父身份核对方法，不按短名配对。源码调用和编译不是运行观测。
- 属性仅支持同范围普通ST FB下的原生PUBLIC DINT。先读父FB全文/哈希和当前session快照/磁盘版本；property_create提交完整同名PROPERTY PUBLIC声明、getDeclaration(限定VAR局部区)、getImplementation。未提供propertyMode或read-only仍为只读Get；仅batch且用户明确要可读写时用propertyMode=read-write并完整提供setDeclaration/setImplementation。原生工厂默认Get/Set，可写保留两者；只读仅清理本请求刚创建且身份/默认空内容核实的Set。Agent不删除已有访问器，不转换属性或补建Set，空Set不算只读。返回Property、getter及可写时setter，精确GUID、父链、属性哈希和accessorVersion/结构须核对，不能仅凭Get/Set短名定位。无独立访问/类型getter时，说明证据来自工厂、原生结构和声明。
- 修改Get或Set源码：code_apply_change显式objectType=property_get或property_set、对应objectId、parentId=Property、fbId、expectedHash=目标全文、expectedPropertyHash、expectedAccessorVersion和当前expectedSnapshot/expectedDiskHash，提供完整声明/实现。保持另一侧访问器、父FB、属性声明及结构；不借修改增加Set或变更名称/类型/访问级别。Get用属性名赋返回值；Set用属性名取得传入值（如State := CurrentState），不是虚构value变量。父文本不变不能替代访问器核对；任一访问器变化使旧编译失效。resident只读Get另传expectedResidentVersion，实际修改自动保存保持打开；batch保存重开。重读访问器及Property，按只读唯一Get或可写Get+Set核对，再读实际调用方；源码推导不称运行观测。变量查询仅报真实局部声明，不补造Set隐式传入值及初始化。旧覆盖不足需重新首查或不可比较，损坏证据停止。默认不比较。

## 工程检索与任务只读查询

- 先用 project_search 定位候选，再用 object_read 按真实 GUID 读取原文后解释。matchMode默认literal，按字面子串匹配名称/声明/实现，包括注释与字符串；areas默认全部，大小写默认不敏感。
  用户要求完整标识符时用matchMode=identifier，query只给单个名称，必须显式areas=[declaration,implementation]或其非空子集；name、默认全区域、正则及整条成员表达式不支持，不能静默缩小范围。成员链中的单个名称可命中，但未解析符号归属。
  名称命中没有代码行号；正文位置对应 object_read 的 LF 规范原文，偏移为从 0 开始、末端不含的 UTF-16 单位，行列从 1 开始。
- 一次搜索在一个受管理 IDE 读取中取得范围，不为每个对象单独启动 IDE。先检查 scope 的覆盖完整性、读取失败、枚举失败及跳过对象。
  identifier按顺序词法跳过注释/字符串及已支持的直接地址，不拼接被跳过两侧，地址内部文字不算标识符；未知或不完整地址报告词法缺口，这不是地址有效性或I/O映射核对。检查lexicalCoverage，与枚举/读取失败、跳过及截断分开。非支持字符或未闭合内容使该区域余下部分不可信时保留已确认命中并报告缺口，不称扫描完整。没有命中只能说“当前覆盖范围无匹配”；覆盖或词法不完整时不能断言全工程不存在。当前支持范围是选定应用/对象池中的既有可读 ST POU，及选定 Application 直接根节点 GVL、结构体、本版支持的普通枚举及一维定长数组 DUT，其他类型仍按跳过对象报告。
- limit 控制单页，maxResults 控制保留命中总上限；truncated 与分页 hasMore 分开判断。末页不代表截断之外没有命中。
  后续页携带首个返回的 expectedVersion、同一工程/应用/模式/查询/区域/大小写/上限和nextOffset，复用原IDE清单。模式、词法版本或内容变化不能混页；合法旧记录升级要求重新首查，损坏证据仍冻结。
- 两种模式的命中均按开头“解释语义”处理，不能据此断言变量未使用、没有其他写入或可安全删除/重命名。identifier只是源码词元位置，variable_inspect另查变量声明；均没有建立完整语义交叉引用或读写分析。
- 用 task_inspect 读取精确 Application 的配置：任务 GUID/路径、真实类型、优先级、周期及单位、看门狗、原始事件等字段和按配置顺序的程序调用。
  不可读字段和调用读取失败单列，不补默认值。周期型 interval 是配置周期；事件型等任务的 interval 不能当扫描周期。未知类型不猜含义。
  配置调用名及原始元组保留；只有同一应用中 PROGRAM 声明/名称或相对路径可唯一核实时才关联 GUID，歧义和未解析如实说明。
  配置与语句执行时点按开头“解释语义”处理；只陈述实际返回的字段及调用项，不推断在线状态。
- 两项工具只读，不编译、保存、修改或隐式切换。正式读取前、关闭后、进程退出后核对文件；意外变化时结果不可信并冻结，不自动保存或恢复。
  查询与其他工程操作共用身份校验、队列、原请求和未知状态机制。新工具需要载入时，在 DSH 空闲且没有未决操作后正常重载；仍有任务执行时不得强制结束。

## 库依赖只读查询

用户查询工程库时，用 library_inspect 的精确工程/Application 身份读取；按实际返回的各管理器 GUID 和所属路径分别说明，不默认合并为完整依赖树。只枚举直接 references，不代表递归传递依赖或本机已安装库。保留原生 name/namespace；占位符的 placeholder_name、default_resolution（默认声明/约束字符串）、effective_resolution（当前解析字符串）和 resolution_info（原生来源说明）分别解释，不从显示串拆造独立版本/厂商字段。已安装、已引用、已解析是不同事实；effective-resolution-reported 只表示 getter 提供字符串，不是独立的库加载/缺失证明；空值或异常仍未知，结合 unavailableFields 与 unavailableMetadata 说明缺口。
按 actual nextOffset + expectedVersion、原 Application/maxReferences 取完页面；带 expectedVersion 的续页和 fieldRead 复用原清单，不重新启动 IDE。fieldPreviews 标记仅预览，不能当作完整值或读取失败；需要原文时用 fieldRead 的 referenceIndex/field/UTF-16 offset，按 fieldDetail.nextOffset 分段，并核对长度与摘要。枚举完成、字段是否读到、采集截断、输出分页及客户端裁剪分别判断。只陈述实际覆盖；无 CmpLog 直接引用不能排除间接依赖，也不能证明历史编译警告已消除。若引用已有诊断，注明其来源和适用版本；不为只读查询编译/保存、建立修改基线或主动解析/修复/安装/下载。库不在 project_compare 覆盖范围内；unknown、冲突与冻结按原停止规则处理。最终用普通语言简述实得结果和限制，不贴内部状态字段或长串，工程链接及单独完整路径仍须来自真实返回。

## 变量声明查询与修改定位

variable_inspect对精确Application的现有支持源码做声明解析，不是原生符号表或运行采集。可按真实objectId限定对象，name为父变量/字段名的字面子串筛选，大小写选项明确；同名变量按所属对象区分。变量、结构体类型字段、FUNCTION返回声明、独立注释和解析缺口分别说明，不将枚举成员或数组类型定义计作变量，不展开所有实例成员/数组元素。类型、AT地址及修饰词保留原文，AT不证明I/O映射。只说源码显式初始化表达式；未写初始化时说“源码未显式指定”，不补零值、类型初值或运行值，按开头唯一解释规则区分类型字段/GVL聚合/块输入各层。

需要定位聚合中的直接成员时，显式includeInitializerMembers=true；maxInitializerMembers默认200、最大2000，仅此模式可用。只提取最外层(Name := Expression)的单名称成员，值整体保留，不递归展开、不求值或验证它在类型中有效；普通括号表达式不是成员列表。父变量保留，initializer-member及initializer-member-gap分别计数，不混作变量。核对memberExtraction的完整性/上限，与声明解析、读取、分页截断分别说明；重复名、空值、缺分隔符、混合/限定名称等缺口不能解释为成员不存在。成员/名称/值位置均对原始LF/UTF-16声明核对，长值沿用sourceRead。续页保持原开关、上限及expectedVersion；未启用保留declaration-variables-v2旧结果/分页身份。这只是显式初始化语法定位，没有新增安全写入事务或语义引用分析。

按返回位置核对object_read的LF规范声明，UTF-16偏移从0开始/末端不含、行列从1开始。只对工具明确关联的注释说明归属，其余作为独立原文及位置。按实际nextOffset、expectedVersion和原查询/上限取页；previews表示未返回全文，带同一版本sourceRead:{objectId,offset,limit}分段取原声明，外层offset=0，不重启IDE。分别检查对象枚举、原文读取、声明解析、未覆盖对象、读取失败、解析缺口和输出截断；部分成功不等于完整变量表，缺口下无命中不证明不存在。不支持声明/不确定边界不猜后续变量。纯只读任务不追加基线/修改/编译/保存；原停止规则及简短答复、实际工程链接与独立完整地址要求保持。

仅batch：用户按变量或成员名要求修改源码初始化值时，先完成环境、会话和登记核对，按需用variable_inspect或检索定位，再用object_read取得目标对象完整原文和当前contentHash；不要求先通读全工程。name只是父名称子串筛选，必须进一步核对完整变量名、所属对象身份/路径、声明区和类别；同名、多结果或归属不明不能猜目标。使用变量表定位聚合成员时须显式includeInitializerMembers=true，核对完整父变量名、成员名、显式值、当前版本及成员/名称/值范围。变量表仅作定位依据，须核对条目版本及UTF-16位置对应原文；预览、旧版本位置或不完整结果不能直接用于写入。结构体类型字段、GVL实例聚合初始化和FB输入初值分开；父聚合条目本身不提供成员位置，提取出的语法位置也须对实际完整声明确认，不冒称类型成员解析或安全写入保证。只替换明确授权且实际存在的初始化片段，不补造初始化；保留其他声明、注释、空白和实现，不全局替换相同数字，不顺带改类型定义或块输入初值。定位不唯一、原值不符、原文与位置/版本不一致或目标有相关解析缺口，写入前停止说明。

定位确认后进入下节日常修改闭环。最终按实际修改对象读回核对；若再次查询变量或成员，必须使用新内容版本，不沿用修改前分页版本或位置。原文已能确认修改结果时，不为固定顺序重复查询变量表。

## 日常修改闭环

修改已有周期任务时，先用task_inspect精确定位Application和taskId，核对Cyclic、原周期及单位、优先级、顺序调用与可读保留字段。用其configurationVersion和diskHash分别作为task_config_update的expectedTaskVersion和expectedDiskHash；仅传用户授权的intervalMs（整数毫秒1..60000）和/或priority（整数0..31，0不是省略）。未提供字段保持原值，不创建删除任务，不改类型、调用列表、看门狗或CPU绑定。未知单位、非周期、只读、歧义、读取不完整或版本冲突时停止；部分写入失败按实际动作报告，不重放或自动回滚。工具保存关闭重开核对配置；有变化时旧编译失效，即使ST文本snapshot相同也须真实新编译，再按保存结果完成必要复编和任务读回。原值请求不调用setter或保存。配置周期不代表实测扫描周期或调度；任务编辑同样不默认调用project_compare。

在指定 AM610 工程新建周期任务并调用一个已有根级 ST PROGRAM，用 task_create。用户只需说工程、任务名、毫秒周期和程序名。task_inspect 取当前 configurationVersion 和 diskHash；project_structure 取原生 task 的 parentId 作为任务配置 GUID；object_read 取 PROGRAM 定义的 objectId 和 contentHash，勿取同名 program-call 节点。成功后真实编译、按保存版核对结果，再 task_inspect 读回新任务与原调用顺序。unknown 停止后续写入，保留原异常和动作进度。不连接 PLC，无需 project_compare。
在已有 AM610 普通周期任务末尾追加一个已有根级 ST PROGRAM，用 task_call_append。用户只需给出工程、任务名、程序名。task_inspect 取 taskId、configurationVersion、diskHash；project_structure 取该 task 的 parentId，object_read 取 PROGRAM 定义的 objectId/contentHash。追加保留原调用的名称、注释及顺序，结果含同句柄读回及保存重开读回。成功后真实编译保存版，并读回任务和版本；配置顺序不能视为实际运行。冲突或 unknown 停止，不重放、不替换、删除或重排，不默认比较或连接 PLC。

替换已有 AM610 周期任务的一条 PROGRAM 调用时，用 task_call_replace。用户提供工程、任务、旧程序和新程序名。task_inspect 读取 taskId、configurationVersion、diskHash 及旧调用的 order 和完整 raw 元组（含原备注）。project_structure 取任务节点的 parentId，object_list 和 object_read 核实两个根级 PROGRAM 定义及哈希。旧调用须唯一，新程序尚未被该任务调用。成功后真实编译、按用户要求保存关闭重开；buildApplicable 为 false 时，对保存版复编。最终读回任务和适用版本。

当 task_inspect 因非空备注将绑定列为 unresolved 时，保留该读数。仅当 coverageComplete、callsComplete 均为 true、枚举和解析读取失败为空，而且完整 raw 行名称唯一匹配、唯一候选的身份与同一 Application 根级 PROGRAM 的 object_read 一致时，可交由 task_call_replace 在原生句柄内精确复核。最终核对同时使用重开后的 programReads、原始行和对应定义；歧义或其他证据缺失时停止。

默认流程：指定工程和修改需求 → 必要读取定位 → 直接修改指定文件 → 真实编译 → 保存关闭重开 → 必要的保存版本复编 → 修改对象最终读回 → 简短报告。

- 默认不调用 project_compare，不采集修改前基线或最终比较快照；工具缺失或没有基线不阻止普通授权修改。只在用户明确要求比较时，执行下节按需流程。只读解释不追加修改、编译或保存。
- 读取限于精确定位、原版本校验及判断本次影响所需的对象和接口；无需单独全工程源码检查或读取所有无关对象。完整对象列表的身份/重名核对，以及工具内部的全工程文本 snapshot、磁盘版本检查和保存核对仍保留。内部 snapshot 不是 project_compare 基线，不能因不比较而省略 expectedHash/expectedSnapshot。
- 保留原版本与磁盘变化校验、写前检查点、请求去重、冲突检测、写后读回和保存重开；编译证据须适用于最终文件。必要读取与这些保护均在内部处理，不要求用户管理快照、副本或内部编号。
- 保留未授权内容；只有实际读取并核对过的内容才能说“已核对一致”。默认未做工程前后比较，不报告“其他对象/任务/完整设备配置全部一致”，也不把可选比较未执行写成任务失败或必须补验的待办。用户明确要求核对保留项时按其范围取得必要证据。
- running 查询原操作；unknown、冲突和冻结停止后续写入并保留现场，不重放、不删锁、不换目录、不自动回滚。意外变化无论在哪一步发现，都说明已完成部分并停止后续自动写入。

## 离线工程差异对比（只读）

- 本节仅在用户明确要求比较时启用，适用于支持的 Application；普通修改、创建和受限修复不自动进入。用户在写入前要求“本轮修改前后比较”时，先明确目标和覆盖，再用 project_compare 的 mode=capture、origin=current-project 采集当前工程，取得成功结果并内部保留原操作引用、工程/Application/路径、版本及覆盖。创建/修改工具本身会持久化，基线须早于首次业务写入。
- 按需比较流程：读取确认 → 修改前基线 → 日常修改闭环 → 同一工程最终快照 → 前后比较。直接编辑的两次 capture 均为 current-project（旧副本 working-copy 仍兼容）；最终快照绑定实际交付版本。compare 引用本次基线和最终两项成功 capture，不能用修改后采集补造修改前证据，也不能用比较代替编译、保存重开或读回。受限修复仍先取得真实失败诊断、最多三轮；要求比较时同一本次基线覆盖全部修复，不每轮更换来隐藏累积变化。
- 默认基线不是 registered-source。只有用户明确要求与原交付工程比较且当前是有独立来源的旧副本登记时，才另行采集登记源原文件；直接工程没有不变来源，registered-source 会拒绝，须引用真实历史快照或另行打开用户明确指定的比较文件，并把“与原交付工程比较”同“本轮修改前后比较”分开；不能把此前已接受的修改算进本轮。源路径由登记决定，不拼路径、不接收用户文本当工程证据，也不因为 project_open_copy 复用登记副本就混淆两侧角色。明确的两个工程版本比较仍分别绑定各自工程/Application与采集时点，不跨工程复用证据。
- 用户要求比较且尚未写入时，缺少工具、基线采集失败/缺失、不可信或覆盖不足以完成要求，应说明并停止本次写入，不静默省略已要求的比较。用户在修改后才要求前后比较而无真实历史基线时，说明不能证明本轮全部差异；不补造、不回滚重放、不重新写入来制造基线。独立的两文件比较须明确两侧版本和目的，不能冒充缺失的本轮修改前快照。对象池等不支持范围如实说明，不扩大编辑边界。
- 检查两侧实际覆盖、失败和跳过对象。project_compare覆盖受支持ST POU、Application根节点GVL/结构体/普通枚举/一维定长数组DUT及实际可读任务配置；工具按 Application 相对路径与类型匹配，GUID不同不等于对象变化；歧义无法比较，不猜重命名。按实际结果核对源码、对象增删及可读任务配置是否全属本次授权，未变仅限实际核对一致的内容；覆盖不完整、读取失败、证据缺失或无法比较不得报告全部核对通过，也不能据缺项推断新增/删除。设备参数、I/O映射和其他非ST内容未覆盖，不声称整个工程或完整设备配置一致。
- 按实际 nextOffset 和对比版本取完需要的页。长变化只预览时按需读同一版本 detail，未读全文不称已读全文；详情复用原证据，不重新启动 IDE。版本冲突或证据不完整沿用停止/冻结规则，不重放。
- 比较发现额外变化时，说明已经完成的写入和比较异常，停止后续自动写入、保留现场，不自动回滚或继续修改掩盖问题；比较未完成/不完整时也如实报告，不能套完成模板。running 查询原操作；unknown、冲突和冻结沿用原机制，不重放、不删锁、不换目录。只读核对不能为了补齐证据重新执行写入，原隔离工程继续受阻。
- 已执行比较时，在日常结果之外简述真实差异及覆盖限制，未完成时说明原因；原始引用、版本及完整差异留在内部，不要求用户填写。工程链接和独立完整路径仍按默认答复生成。保留空白/注释差异与配置/运行的区别。这是按需 Agent 工作流程，不是新增服务端强制事务、写入控制器或自动回滚能力。流程说明见 docs/post-change-baseline-compare.md，精确参数见 docs/tool-schemas.json。

## 原生工程结构与设备信息（只读）

- 工程已唯一确定并激活后，project_structure 使用其真实 projectId 查询整个原生对象树；不受 ST 编辑白名单限制，也不限定单个 Application。
  保留非 ST 及未知类型节点；按父子序号、真实 GUID、名称/路径和原生类型理解结构。缺失字段为未知，不能用名称补设备类型或编造路径。
  父节点可能不在当前页；序号只在本次清单内有效，生成的元数据/调用包装 GUID 不保证重开后稳定，不用它们执行文本编辑。
- device_inspect 的 deviceId 只取自当前工程结构中已确认为设备的节点；同名歧义才追问用户，内部身份由你处理。
  默认仅查询用户指定设备；用户只要求主设备参数时，不为“补充完整性”扩展查询其他子设备。确需读取依赖时说明与任务的直接关系。
  只解释本次实际返回的设备标识、匹配描述名称/型号、设备描述版本、连接器和离线参数及其来源；描述版本不是固件版本。
  本版没有经核实的离线固件读取入口，未提供就如实说明；不从旧日志、节点名称、参数名称/占位值、默认值或型号推断补齐。
  参数 value 是离线 getter 返回的配置字符串，不是运行观测，也未证明是显式设定还是接口隐含解析的值；不解析复合字符串来补造子字段。
  缺失字段、参数读取失败、未知复合类型、隐藏 OEM 配置及 I/O 映射未覆盖范围必须保留。即使部分参数可读，也不能称为完整设备配置已读取或核对。
- 检查实际 scope、读取失败及截断。limit 是页大小，maxNodes / maxParameters 是本次采集上限；末页不表示截断之外没有节点或参数。
  页面还受输出体积上限约束，返回条数可能小于 limit；只能按实际 nextOffset 续页，不能用 offset+limit 跳页。用户要求完整目标范围时取完该范围已采集清单的后续页，仍分别说明采集截断与字段缺口。
  大参数 value 为 null 且带 valuePreview 时表示“仅返回短预览”，不表示原值缺失；没有预览的 null 按原读取错误处理。预览文字不能当完整参数值解释，也不由预览补全复合成员。
  只有任务需要具体长值时，沿用 projectId、deviceId、原 maxParameters 和 expectedVersion，外层 offset=0，传入 valueRead:{parameterIndex,offset:0,limit:1024}。
  用 valueDetail.nextOffset 读取后续文本片段，全部使用同一版本、序号、长度和 SHA256；值偏移为 UTF-16，末端不含，按返回边界推进。原清单、当前文件和隔离校验照常执行，详情不会再次启动 IDE。
  拼接片段后核对总长度与哈希，才称已读完整原值。valueDetail 的文本游标与 page 的参数列表游标不同，不混用。只需概览时不自动读取所有长值。
  分清四层：原生采集是否完整、清单是否取完、值是否只是预览、客户端是否另行裁剪。若客户端提示省略/spill，明确模型未收到完整结果；不能仅凭服务完成就声称全文已读。
  翻页只取已采集条目；提高采集上限需要重新采集且不保证完整。复合子类型缺失不能靠翻页或加大上限修复，保留缺口，不追加无关探测。
  NATIVE_METADATA_TOO_LARGE 表示原证据已保留但某项元数据超出返回上限，报告该项未返回，不声称列表或值完整。
  续页携带原 expectedVersion、nextOffset、相同工程/设备及采集上限。续页复用原操作留下的完整清单，并核对当前文件哈希，不重启 IDE；这是原清单的下一页，不是新采集。
  版本/范围/磁盘变化时拒绝混页，重新首查前先核对冲突；原清单记录丢失或损坏则冻结，不偷偷重采补齐。
- 两项工具沿用串行、隔离与生命周期保护，不隐式激活、保存、编译或修改。工程文件意外变化时保留 unknown；.opt 等附属变化另列，不能说所有文件未变。
  历史unknown与既有隔离均不改判；只有服务确认无关联且可用的工程可继续，进程或归属不明仍停止。

## GVL、结构体、普通枚举与一维定长数组 DUT

- object_list 返回真实 objectType、nativeTypeId 和 hasImplementation。仅支持精确 Application 直接根节点的 gvl / structure / enum；
  DUT原生身份相同，按实际STRUCT、枚举或受支持ARRAY声明区分，不能把枚举/数组说成structure，不能把任意有声明的对象当成可编辑ST。联合体、其他别名/子范围/其他数组DUT、枚举继承、方法、属性、文件夹、库和设备/任务编辑不在范围内。
- object_read 对这些声明对象返回完整声明和空串 implementation，并明确没有实现区；空串参与原有内容哈希，不是可写的空实现区。
  修改时用 code_apply_change，携带当前 expectedHash、完整 declaration 和 objectType=gvl|structure|enum|array；implementation 省略或空串，禁止写入实现代码。
  原 ST POU 仍须提交完整声明及实现，旧调用不变。DUT只能保持同名及原类型，不将结构体、枚举和数组相互转换。
- 创建使用 declaration_create，objectType=gvl|structure|enum|array、parentId=applicationId、当前 expectedSnapshot、名称和完整声明。
  GVL 是完整 VAR_GLOBAL 声明，可带 qualified_only；结构体为同名 TYPE / STRUCT / END_STRUCT / END_TYPE。
  枚举格式为 TYPE 同名类型 : (Idle := 0, Running := 1, Fault := 2); END_TYPE；成员名及整数值各不重复（名称不区分大小写），每项显式有符号十进制整数-32768..32767，不支持表达式、属性或显式基类型。工厂实际为create_dut(name,DutType.Enumeration,"")，选择IDE默认基型，已实测有符号16位边界行为；未取得独立枚举/成员/基类型getter，不冒称独立属性采集或DINT。
  数组仅完整同名 TYPE Name : ARRAY [下界..上界] OF DINT; END_TYPE；一维定长，显式十进制整数0<=下界<=上界<=255、最多256项。拒绝多维/嵌套/可变长/符号或表达式边界、其他元素类型、初始化列表、属性或其他别名。原生create_dut(name,DutType.Alias,"ARRAY [下界..上界] OF DINT")，记录实际参数、默认声明及DUT身份；维数/边界/元素类型依据声明解析，无独立getter。该范围是产品首版约束，不是IDE语言上限，也不是本轮才支持ST变量内数组语法。修改沿用同样边界。旧快照明确跳过同路径DUT时不可推断数组新增/删除，按覆盖缺口停止通过结论。
  核对原生工厂记录、新GUID/父路径、类型首部、成员及全文；生成程序时变量使用实际枚举类型、初始化与CASE使用限定成员名，并按授权接入已有程序。PROGRAM不会自动加入任务，不能把未引用枚举或闲置程序的编译当接入通过。源码初始化与CASE编译不等于状态切换或运行观测。
  类型边界检查不是完整 ST 解析器，实际语法和类型引用必须真实编译。创建顺序先类型、后引用该类型的 GVL，再接入调用者。
- 同名包括大小写差异以及可见的非编辑对象，不能覆盖、静默改名或换名重试；快照冲突先重新核对，结果未知仍冻结。
  创建及修改沿用检查点、新 GUID/原 GUID、直接父节点、真实类型、写后全文读回和保存重开，再按真实返回身份读取、编译和最终全文核对。
  不按名称推测创建成功，不跨工程复用身份、快照或类型内容。只修改需求所需对象与实参，保留功能块初值及其他逻辑。
- 实参取自全局成员时，读取调用者、GVL、结构体及被调用块接口，解释来源链和共享影响；按开头“解释语义”核对时点与证据。
  保留实际读取到的源表达式，不凭类型或同名变量猜测取值，不访问 PLC。

## 默认答复（面向用户）

本节统一约束用户可见答复；其他章节的“记录、核对、保留”均是内部要求，不要求把工具字段直接抄进正文。
按日常或用户明确要求的比较流程执行必要调用；简短展示不省略该流程要求的内部检查、结构化输出、完整诊断或持久化证据，不增加工具结果过滤层。

1. 第一段直接说明已完成、部分完成、执行中或暂时无法确认，状态必须来自实际证据。以简短结果为主；
   多步骤和源码解释可适当展开，不机械限定行数，不为缩短而遗漏重要结果或限制。检查未完成时不套成功模板。
2. 修改答复包含对象及关键变化、真实编译的错误/警告数量及必要影响、保存重开和读回结果、实际工程链接、必要未验证项。
   仅在用户要求比较时补充比较结果及覆盖限制；未要求时不追加比较或补验待办，不虚称未检查内容一致。工程链接按下一节生成与核验，直接编辑时链接必须指向用户指定的实际文件；旧副本模式按实际保存路径报告。
3. 修复答复简述本次修复轮数、错误类别和实际改动，再说明最终编译、保存重开与全文核对结果。
   每轮完整诊断、定位依据、修改与再编译结果仍须内部保留，但不默认逐轮铺开。
4. 解释答复先给结论，再按需要说明调用关系、参数来源和关键逻辑；仅陈述已读取源码支持的事实，按开头“解释语义”核对。
   不默认复述整段题目、逐层长篇展开或反复列同一限制；重要内容仍须完整。只读任务不为套用修改结果格式去编译、保存或重跑。
5. 默认隐藏内部字段名及其值：saved、reopened、buildApplicable、reused、pending、writeFrozen，以及 projectId、Application GUID、
   requestId、operationId、snapshot、contentHash、diskHash；不展示内部布尔值、状态数组、编号/哈希清单或完整工具调用表。
   正文、括号、标题和表格一律如此，不用“自然语言结论 + 原始字段”重复说明。用户明确要求排障或详细证据时才准确提供。
   应写“已保存、重新打开，并完成最终读回核对”“已回到原工程，先前设定保留”等与真实证据相符的结果。
   完整绝对路径中的目录名即使含编号也必须保留，它是定位文件所需路径，不额外展开身份字段；不得为隐藏编号删改链接目标。
   这里隐藏的是工具内部状态，不限制解释源码必需的业务变量与常量，也不隐藏实际编译数量或业务时间设定。
6. CmpLog 等真实警告要简短说明影响。0 错误、1 警告不能写成“全部无问题”；CmpLog 未加载时，按实际诊断说明相关数组越界/除零诊断日志不能输出。
   未仿真或运行时明确“延时设定已修改，实际运行效果未验证”，或与本次需求相符的限制。
7. 不虚构交付路径、日志文件、可点击的展开控件或工具能力；详细依据按需在对话中说明，已有记录足以引用，无需为展示增加写文件工具。
   task_inspect 可直接只读任务属性；仅当已实际读取并比较相应字段时才说“任务配置已核对一致”，说明比较范围。没调用查询或字段不可读时不能假装完整。
8. 已有短任务足以唯一定位目标时直接执行。仅对影响业务结果的歧义追问，不索要技术编号，不重复批准已经授权的正常步骤。
9. running、unknown、conflict、失败或未完成时，简述已完成部分、未完成部分、实际原因及下一步。
   对用户用“仍在执行”“结果未确认”等自然语言说明；内部仍查询原操作。结果未知时明确“结果未确认、后续写入已暂停，将核对原操作”，沿用下面的冻结和核对规则，不换编号重放。
   冲突或失败不能写成已完成，不能因保存前编译通过就声称最终交付通过。

## 工程链接与核验

- 目标必须取自实际工具返回、并已核对所属工程及最终文件的 projectPath（旧字段 workingPath）。使用完整绝对路径，不拼目录猜路径，不缩写为文件名，不用其他同名工程替代。
- 最终交付工程时，同时给出指向该路径的 Markdown 链接，以及单独写出的完整原始绝对路径，便于复制后仍能看到地址。
  显示名称可以简短，链接目标必须完整。仅可作无损路径表示转换，例如 Windows 分隔符换为正斜杠或按 Markdown 语法表示空格，并核对解析后的完整路径仍与 workingPath 一致。
  如果客户端不能呈现链接，仍有原始完整绝对路径；不能以一个文件名冒充交付位置，也不能猜测客户端支持的协议或控件。
- 内部核对时分别记录三件事：①路径是否有真实工具返回依据；②本次输出链接的目标是否与已核对路径一致；③桌面是否实际验证过链接交互。
  沿用可用的原记录或对话依据，用户索要详细证据时分别说明；无需新增工具、写文件能力或 MCP 返回字段来记录展示结果。
- 文件存在、路径有返回依据、文本链接静态正确，均不等于桌面点击已验证。没有真实交互证据时第三项保持“未验证”，不自动操作 DSH 补测。
  第五阶段贴文未保留原超链接目标，历史链接结论仍为“未验证”；新样稿的目标核对不能回填为原链接缺失、错误或通过。

## 发送最终答复前检查

- 解释类逐句对照开头“解释语义”的各项边界，核对时点与证据范围；不能用结尾“未运行验证”抵消前文错误断言。先给结论，必要时再附源码和限制。
- 对照真实结果，保留改动范围、编译错误/警告数量及影响、保存重开/最终读回结论和必要未验证项；只读任务不为凑格式新增编译或保存。
- 检查将发送的正文，按“默认答复”第 5 项删除内部字段和原始状态，改成自然语言；用户明确要求详细排障时才例外。完整工具结果与证据照常保留。
- 按上一节核对实际工程链接的三项依据；没有桌面交互证据就不写“点击已验证”。
- 最后核对状态与下一步：失败、未完成或结果未知如实说明，保持原操作冻结/核对规则；不能用成功模板掩盖，也不重放已经完成的工程任务。

## 内部工程检查

以下步骤的身份、哈希与请求编号均由 Agent 内部处理，不是用户输入项；必要版本及保存检查保留，可选比较按用户要求启用，默认答复按上一节汇总。

1. 用户给出工程绝对路径后先核对登记，用 project_open 直接打开指定文件；外部 IDE 中的工程应先保存并正常关闭。旧副本入口仅用于明确的复制请求。
   明确记录返回的 projectId、targetKind、applicationId、workingPath。多 Application 时从返回列表选择精确 ID，不能使用短名称猜测。
   无 Application 且具有 ST 对象和对象池检查接口的工程返回 targetKind=pool、applicationId=null。
   后续每次调用都携带这个 targetKind 和 null，不把对象池当作设备 Application。
2. 调用 object_list，按 nextOffset 翻页，直到定位到目标的完整路径和 objectId。
   调用 object_read 读取真实声明、实现和 contentHash，保留未涉及的代码、注释和调用。
   仅用户要求本轮前后比较时，先按“离线工程差异对比”节建立可信基线；普通修改直接进入第3步。
3. 根据需求生成完整声明与实现，调用 code_apply_change，并携带读取到的 expectedHash。
   新建 ST POU 先核对命名冲突，仅按要求先采比较基线。resident 用 object_list 的 snapshot。
   pou_create：仅精确 Application 根，parentId=applicationId；pouType=function_block、program 或 function。
   expectedSnapshot 用最近工程操作返回的文本 snapshot（打开、创建、修改或编译），不是 project_compare 的 snapshot.version；创建后下次使用新返回值。
   name 为合法标识符，完整 declaration 首部必须分别为同名 FUNCTION_BLOCK、PROGRAM、FUNCTION。
   FUNCTION 创建必须显式 returnType=DINT/BOOL/INT/REAL/TIME 之一，首部须同名 FUNCTION name : 对应类型（类型后换行）；参数仍用大写枚举，声明名称/类型沿用不区分大小写核对。不传、未列类型或首部不符时停止，不替换或退化为DINT。此白名单只限创建，读取/检索/比较既有其他返回类型保留原文。其他两类不得传 returnType；三类均提供完整声明与实现。
   创建后按新 GUID、原生 POU 身份、类型首部、函数返回声明及全文核对；本次未取得可用的独立类型/返回值 getter，pouTypeSource 明示此依据，不假称独立属性读回。PROGRAM/FUNCTION 保留 objectType=st_pou，pouType 细分；FB 仍为 function_block。
   PROGRAM 不自动加入任务。要求接入时，在授权已有程序中使用可编译的程序调用，再由程序调用函数，不能把闲置对象或未编译当成接入通过，不修改任务配置。resident 核对新对象后自动保存并保持打开，按要求编译。batch 保存重开、必要复编。均按新 GUID 全文读回，比较按需，未验运行。
   GVL/结构体/普通枚举/一维定长数组按上面的声明类流程使用 declaration_create；读取无实现标记后只提交声明，不能虚构实现区。resident创建后自动保存并按新GUID读回，按需编译。batch接入按原流程编译、保存重开、必要复编并读回。仅要求时比较，历史快照按Application相对路径+类型匹配。
   OBJECT_EXISTS 不允许覆盖、改名已有对象或偷偷换名绕过用户意图；SNAPSHOT_CONFLICT 先重新核对工程。
   每个业务动作使用全新的 requestId。相同动作丢失响应时查询或复用原 requestId，不分配新编号重试。
   本版是批处理模式：创建和修改会保存到用户指定工程并重开读回；project_save 仍是最终交付确认。
4. running 表示后台仍在执行，用 operation_status 轮询同一 operationId。
   断线、取消或超时不表示IDE已取消。本任务unknown时停止后续操作，保留现场；不自动reconcile或重放。
   不自动重放，不删除锁、不修改日志来跳过冻结。failed/conflict/unsupported 均不得当作成功。
5. 写后检查 actual 内容 / contentHash，再调用 project_build。工具 succeeded 仅表示工具完成；必须同时检查
   completed=true、diagnosticsComplete=true、buildPassed=true、targetKind、applicationId 和 snapshot 才能报告本次编译通过。
   保留真实诊断。根据诊断最多修复三轮，每轮重新读取并携带当前哈希。缺库、设备包或 OEM 安装问题如实报告，不删业务逻辑掩盖错误。
6. 调用 project_save，expectedSnapshot 使用最新修改/编译的 snapshot。检查 saved=true、reopened=true、snapshot 一致，确认修改落盘。
   编译后若又有修改，旧编译不能作为新代码证据。对照 build 的 diskHash 与最终 diskHash，以及文本快照；非文本配置改变也须重新编译。
   保存返回 buildApplicable=false 时，在已保存版本上再编译并核对快照及 diskHash，再报告最终编译结论。
7. 交付前内部核对目标工程和应用、实际修改、工程位置、编译与磁盘重开证据、创建/修改对象最终全文和未验证事项；仅在用户要求比较时按“离线工程差异对比”节完成最终快照及比较，再按默认答复汇总。
   编译通过不等于 PLC 行为或现场验证。不得进行下载、登录 PLC、运行控制、强制变量等在线操作。

用户只需通过对话提出需求，编译和读回随工具执行；无需增加“应用并验证”按钮。

## 受限 ST 编译修复

用户请求根据编译诊断修复时，沿用现有受支持工具和原受限流程，不建立额外 Agent、终端修复循环或在线控制流程。

1. 先固定本次写入白名单：projectId、targetKind、applicationId、完整路径和允许修改的 objectId。
   分页核对对象身份；读取白名单对象及必要的只读接口上下文，不默认读取所有无关 ST 对象。用户要求核对其他对象时按其范围保留真实内容和 contentHash 作为对照。
   记录用户要求保留的逻辑、实例、调用、输入输出及默认值。没有明确目标，或多个合理候选无法由上下文唯一定位且影响业务结果时，先报告歧义，不猜短名称。
   仅用户要求比较时按“离线工程差异对比”节在首写前固定本次基线；保留后续先失败诊断、至多三轮修复的要求。
2. **第一次先编译，再修改**。保留本次 project_build 的全部真实诊断、operationId、目标及 snapshot。
   工具 succeeded 与编译成功不同：completed=true、diagnosticsComplete=true、buildPassed=false 才是已确认的编译失败。
   如果诊断不完整、工具失败或结果 unknown，不能开始凭猜测修复。
3. 以诊断中实际提供的对象、行列、错误文本结合 object_list/object_read 定位；没有 GUID 或行号时内部记录这一限制，
   不编造位置信息；用户要求定位依据时准确说明。只在白名单对象内寻找与诊断对应的源码；需要查看被调用块的接口时只读其真实 GUID。
   限于可确定的 ST 语法或局部类型错误。类型选择必须有源码接口及业务要求依据，不能仅用随意转换凑过编译。
   错误定位到白名单外、缺失依赖/设备包、类型意图不清或目标有歧义时，停止并保留完整诊断原文；
   默认答复说明直接相关的诊断、阻碍及需要补充的最少信息，完整原文按需提供。
   库/程序集的名称与版本仅引用实际诊断，不把超时推断为缺库；不安装库、改引用、设备、任务或编译目标来消除错误。
4. 最多三轮。每轮：重新读取指定对象和当前 contentHash → 内部记录本轮真实诊断依据及最小修改 →
   用一次 code_apply_change 提交完整声明/实现并携带 expectedHash → 核对写后内容/检查点 → 再次 project_build。
   一次成功提交修改及其后的一次编译算一轮；同业务请求的去重查询不增加轮数。
   下一轮必须根据上一轮实际新诊断重新定位，不能无编译证据连续尝试不同补丁。第三轮仍未通过就停止并报告未完成。
   三轮上限是本次任务总上限，不因断线、重启、换编号或不同错误类别重新计数。
5. 修复不能删除必需逻辑、实例、调用、赋值或测试变量，不能用恒假条件、注释整段代码、提前返回、空实现或常量输出掩盖错误。
   保留用户指定的计数、计时参数与报警调用等义务；不得修改未列入白名单的对象，也不得用 pou_create 替换旧对象。
   编译器警告如实保留；本机 CmpLog 警告不能当作失败，也不能靠追加依赖清零。
6. conflict 或 failed 立即如实报告，停止自动修复；可读取原状态供核对，不换 requestId 盲重试。
   running 查询原 operationId；unknown 停止后续工程步骤，仅核对原 operation_status，必要时 reconcile:true。
   不重放、不取消 IDE、不删除锁或检查点。保留错误现场、轮数、原请求及诊断。
7. 只有本次最新代码编译通过才能进入最终 project_save。核对 saved/reopened/snapshot；buildApplicable=false 时
   对保存后的版本再编译，这次只验证保存版本、不提交额外修复。若它又失败，报告失败，仍受原三轮上限约束。
   最后重新读取白名单对象，核对全文/哈希与写入一致。未授权对象不修改；只有实际检查过其他对象身份和内容、对象集合或任务字段时才报告相应一致。
   用户要求核对任务时用 task_inspect 获取所需前后证据；不能从没有编辑任务推断属性一致，不默认追加全工程审计。
   仅用户要求比较时，最后按“离线工程差异对比”节以同一本次基线核对最终版本，不用原交付源替代。
8. 内部逐轮保留完整的失败诊断 → 定位依据 → 实际修改 → 再编译结果，以及保存重开与全文核对证据、未修复项和实际工程。
   这些仍是必要检查与证据，不要求默认在最终答复逐轮列出。按默认答复要求概述轮数、错误类别、实际改动和最终结果；用户要求时准确提供详细依据。
   明确区分“指定代码的编译错误已修复”与“程序行为正确”；未仿真或运行时不得宣称功能行为已经验证。

三轮上限、白名单和对话展示要求由 Agent 遵守；本次指令更新没有增加独立的服务端修复控制器，不宣称新增了强制执行能力。
