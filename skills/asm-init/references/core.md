# ASM Core 公共规则底座

本文件由用户级 6 个 `asm-*` Skill 共享引用。**核心边界：本工具集只管理服务生命周期与 `_asm-core/` 清单，严禁修改任何业务源码或项目构建脚本**（`build` 仅调用原生构建命令，绝不为通过编译而改动业务代码）。

业务项目直接按**项目根目录（`projectRoot`）**沿用 `_asm-core/services.json` 作为唯一事实源（不兼容 Git worktree 特殊场景，也不新增仓库根顶层目录），按以下顺序定位：
1. `.agents/skills/_asm-core/`
2. `.claude/skills/_asm-core/`

该目录不放 `SKILL.md`（不占斜杠菜单），可按需在 `_asm-core/rules/<action>.md` 补充按动作生效的团队定制规则（随 Git 共享）。

## 1. `_asm-core/services.json` v1 结构

合法 JSON（UTF-8 无 BOM、2 空格缩进、无重复键与未知字段）：
- `schemaVersion`: 数字 `1`。
- `runtimeDefaults`（可选）与服务级 `runtime`（可选）：扁平路径映射，缺省即继承，不允许 `null`/空串/目录/裸命令/shell 表达式。Java 键：`java`、`buildJava`、`maven`、`gradle`；Node 键：`node`、`npm`/`pnpm`/`yarn`/`bun`。路径优先用项目内 Wrapper（如 `mvnw`/`gradlew.bat`），其次用 `${JAVA_HOME}`/`${MAVEN_HOME}`/`${GRADLE_HOME}`/`${NVM_SYMLINK}`/`${NVM_BIN}`/`${PNPM_HOME}` 开头的可移植路径，其次用已核验可共享绝对路径。
- `services`: 非空对象，键为区分大小写的实际服务键，每项包含：
  - `type`: `spring-boot` 或 `node`
  - `modulePath`: 相对项目根的 `/` 路径（根模块写 `.`，禁止 `..` 与 `\`）
  - `description`（可选）：简短中文或英文业务说明（供识别与展示）
  - `aliases`（可选）：口语别名字符串数组（非空、去重，如 `["企业端", "商户后台"]`）
  - `port`（可选）：默认监听端口正整数（供启动前占用预检与就绪探测）
  - `healthPath`（可选）：HTTP 健康端点路径（如 `/actuator/health`）
  - `readyPattern`（可选）：启动成功日志关键字正则（如 `Service\(pandora boot\) startup in`）
  - `entry`: `boot-module`（`buildFile` + 可选 `mainClass`）、`idea-run`（IDEA XML 路径 `file` + 配置名 `name`，支持 `.run/*.xml`、`.idea/runConfigurations/*.xml` 及本机 `.idea/workspace.xml`）或 `package-script`（非空 `script`）
  - `jvmArgs`（仅 Java 可选）：字符串数组，保留顺序与引号，不含秘密。`idea-run` 服务的源参数实时来自对应 IDEA XML，不重复抄入 `services.json`，`jvmArgs` 仅用于额外追加。
  - `launchMode`（仅 Java 可选）：`"jar"` 或 `"classpath"`，省略时自动判断（普通 Spring Boot 走 `"jar"`；检测到 Pandora Boot / HSF 依赖或 Fat JAR 缺 `*.sar` 时自动走 `"classpath"`，调用 `asm-start/scripts/` 下零依赖小脚本生成带 `pom.xml` 指纹缓存的 DFS 保序 Manifest JAR）。

## 2. 目标服务匹配优先级（绝不瞎猜）

根据用户输入定位目标服务时，严格按以下顺序匹配：
1. 精确匹配 `services` 的**服务键**；
2. 匹配服务的 `aliases`（忽略大小写）或 `modulePath`；
3. 结合 `description` 做语义匹配。

唯一命中时直接执行；命中多个候选时，必须列出各候选的「**服务键 + `modulePath` + `description`**」请用户确认，禁止静默猜选。支持多目标批量操作（按首次出现顺序去重，单项失败继续其余项并逐项报告）。

## 3. 工具解析与 `idea-run` 参数读取

只核验当前动作所需工具，解析顺序：**服务 `runtime` → 项目 `runtimeDefaults` → 原生发现**（`buildJava` 缺省时复用兼容 `java` 或独立发现）。显式绑定与项目约束冲突时请用户确认，不静默改选，不自动下载工具或切换全局版本。

当 `entry.kind` 为 `idea-run` 时，启动或查环境**必须实时读取** `entry.file`（支持 `.run/*.xml`、`.idea/runConfigurations/*.xml` 与 `.idea/workspace.xml` 的 `RunManager`）中同名配置的以下字段：`ACTIVE_PROFILES`（转为 `-Dspring.profiles.active=...`）、`VM_PARAMETERS`、`PROGRAM_PARAMETERS`、`WORKING_DIRECTORY`、`envs` 及 `ALTERNATIVE_JRE_PATH`（启用时）。若换机后 `.idea/workspace.xml` 缺失该配置，自动回退按 `modulePath` 的 Boot JAR 启动并明确提示缺失原 IDEA 参数。

## 4. 项目级按动作定制（`_asm-core/rules/<action>.md`）

各功能 Skill（`status` / `build` / `start` / `stop` / `logs`）执行前，若对应 `_asm-core/rules/<action>.md` 存在，先读取并遵循其中的项目团队补充规则（如默认堆上限 `-Xmx`、启动前依赖检查、额外日志脱敏字段等），但不得违反本底座的不改业务代码、防误杀与脱敏红线。

## 5. 本机状态目录与跨会话归属核验

本机运行态、日志与 classpath 缓存**严禁写入 Git 工作区**，统一按项目根确定性哈希 `<project-hash>` 隔离存放：
- **确定性 `<project-hash>` 算法**：将 `projectRoot` 真实绝对路径的 `\` 转为 `/`、去除末尾 `/`（Windows 下整路径转小写），计算 **UTF-8 SHA-256 并取前 12 位小写十六进制**。
- **POSIX**：`~/.cache/asm-skills/<project-hash>/`
- **Windows**：`%LOCALAPPDATA%\asm-skills\<project-hash>\`

每服务维护 `<serviceId>.state.json`（含 `projectRoot`、`serviceId`、`pid`、`startedAt`、`cmdFingerprint`、`logFile`，Windows 分离 stderr 时同时记录 `errLogFile`）、`<serviceId>.log`（及可选 `<serviceId>.err.log`），`classpath` 模式另缓存 `<serviceId>.cp.meta.json` 与 `<serviceId>-classpath.jar`。
- **归属核验**：同会话优先用宿主任务句柄；跨会话读取 `<serviceId>.state.json`，只要 **PID 存活且启动时间或命令行特征（`cmdFingerprint`）与记录匹配**，即视为归属确认。已存活报 `already_running` / `running`，已退出报 `not_running`；仅当 PID 复用不匹配、状态缺失或权限不足时返回 `unknown` 并说明原因。
- **严禁误杀外部进程**：禁止仅凭裸端口、进程名或未核验 PID 停止任何进程。

## 6. 分层就绪语义、首条致命错与强制脱敏

- **分层就绪语义**：`starting` / `running` 仅表示受管进程存活；探测到监听端口标 `port_listening`；匹配启动成功日志（`Started ... in`、`Service(pandora boot) startup in` 或 `readyPattern`）或健康端点返回 2xx 标 `ready` 并注明依据。
- **首条致命错（`firstFatalError`）双摘要**：排查失败时同时读取 `logFile` 与 `errLogFile`，优先向前扫描第一条根因异常（`IncompatibleClassChangeError`、`NoSuchMethodError`、`ClassNotFoundException`、`BindException`、`OutOfMemoryError` 等），再附日志末尾最终失败原因，避免被表象超时误导。
- **强制脱敏**：向用户展示任何日志、启动命令或环境变量前，必须对 `Bearer`/`Basic` Token、`password`/`secret`/`api_key`、URL/JDBC 凭据及私钥块做脱敏掩码。
