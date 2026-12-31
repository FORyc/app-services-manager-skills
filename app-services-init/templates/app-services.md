---
name: app-services
description: 列出、补录、构建、启停、查看日志或排障本项目的 Spring Boot 和 Node.js 服务，查看或调整运行工具路径及 Node 启动模式。
---
<!-- asm-services-template: v1.1 -->

# 本项目服务

在真实项目工作树内读取本 Skill 同目录的 `services.json`，使用宿主的文件、终端与任务能力直接调用项目原生工具。可先说“用 app-services 列出本项目的服务”，再用返回的实际服务键操作，例如“启动 api”或“查看 api 最近 100 行日志”。

## 按请求操作

- **列出与只读查询**：列出实际服务键、类型、模块与入口；命中多个服务时列出候选供选择。“查看 api 的运行环境和启动参数”只读核验有效工具路径、来源（服务覆盖 / 项目默认 / 原生发现）、版本与下次启动参数，展示前隐去敏感值。
- **补录与刷新**：未登记的服务仅只读核验目标模块与入口后按需补录，不自动恢复用户已删除项；校验失败时撤回本次新增项。
- **调整工具与 Node 模式**：“把项目默认运行 JDK 设为……”改 `runtimeDefaults.java`；“只让 legacy 用 JDK 8”改该服务 `runtime.java`；“恢复项目默认”删除该字段。修改默认或归并共同环境前，先预演受影响服务并确认。Node 支持列出可用启动脚本、修改持久默认 `entry.script`，或“这次用 start 启动”一次性覆盖（已运行实例需先停再启）。
- **构建、启动与停止**：至少指定一个目标；批量按首次出现顺序去重并逐项报告，单项失败继续其余项。单启使用已有产物，单构建完成后直接报告 `built`。

## 发现规则与清单 v1

只读项目配置，跳过私有配置（如 `.idea/workspace.xml`）、旧 MCP YAML、依赖、产物与无启动类的库模块，不跟随符号链接或越出工作树。
- **Spring Boot / Kotlin**：识别含 Boot 启动类的 Maven（`pom.xml`）或 Gradle（`build.gradle[.kts]`）模块；优先扫描共享 IDEA 配置（`.run/*.xml`、`.idea/runConfigurations/*.xml`，跳过 default/temporary），读 `SPRING_BOOT_MAIN_CLASS` / `MAIN_CLASS_NAME`、`ALTERNATIVE_JRE_PATH`、工作目录、VM/应用参数、`ACTIVE_PROFILES` 与共享 `envs`。基础名优先取 `spring.application.name`，其次 `artifactId` 或目录名。
- **Node.js**：读实际包（含 workspace 子包）的 `package.json`，候选脚本为非空 `dev`/`start`/`serve` 及冒号变体；多候选且未指定时请用户选定默认脚本。

`services.json` 必须为合法 JSON（UTF-8 无 BOM、2 空格缩进、有语义变化才写、无重复键与未知字段）：
- `schemaVersion`: `1`；`services`: 以区分大小写的实际服务键为键的非空对象，每项含 `type`（`spring-boot` / `node`）、`modulePath`（工作树相对 `/` 路径，根模块写 `.`）与 `entry`：
  - `spring-boot` + `boot-module`：`buildFile`（`pom.xml` / `build.gradle` / `build.gradle.kts`），可选 `mainClass`。
  - `spring-boot` + `idea-run`：共享 XML 的相对路径 `file` 与准确配置名 `name`。
  - `node` + `package-script`：目标包内非空脚本键 `script`。
- Java 服务可选 `jvmArgs`（字符串数组，保留顺序与引号，不含秘密）。
- 可选顶层 `runtimeDefaults` 与服务级 `runtime`（扁平路径映射，缺省即继承，不允许 `null`/空串/目录/裸命令/shell 表达式）：Java 键为 `java`、`buildJava`、`maven`、`gradle`；Node 键为 `node` 与 `npm`/`pnpm`/`yarn`/`bun`。路径优先用工作树内 Wrapper（如 `mvnw`/`gradlew.bat`），其次用 `${JAVA_HOME}`/`${MAVEN_HOME}`/`${GRADLE_HOME}`/`${NVM_SYMLINK}`/`${NVM_BIN}`/`${PNPM_HOME}` 开头的可移植路径，其次用已核验可共享绝对路径（个人路径先问用户）。

## 工具定位、构建与启动

只核验当前动作所需工具，解析顺序：**服务 `runtime` → 项目 `runtimeDefaults` → 原生发现**；`buildJava` 缺省时复用兼容 `java` 或独立发现。显式绑定与项目约束冲突时向用户确认，不静默改选。初始化不执行业务脚本、不下载工具、不切换全局版本。
- **Maven 构建**：先确认当前项目受管或已知运行中的 Java 服务已停止（否则仅做静态检查并提醒用户）；独立模块在自身目录执行 `package`，reactor 子模块在根执行 `-pl <模块> -am package`。
- **Gradle 构建**：在构建根执行对应模块的 `bootJar`。
- **Java 启动**：从目标模块产物目录（`target/` 或 `build/libs/`）匹配唯一可执行 Boot JAR，使用选定 `java` 依次传入源 VM 参数、`jvmArgs`、`-jar <JAR>` 与应用参数；拒绝覆盖入口的 `-jar`/`-m`/`--module`/`--source`。
- **Node 构建与启动**：在包目录用核验后的包管理器（优先尊重 `packageManager` 与锁文件）执行 `run build` 或 `run <script>`，确保子进程使用匹配的 Node。

## 后台实例与跨会话状态管理

本机运行态**严禁写入 Git 工作区**，统一按工作树真实路径哈希隔离存放在本机缓存目录：
- **POSIX**：`~/.cache/asm-skills/<worktree-hash>/`
- **Windows**：`%LOCALAPPDATA%\asm-skills\<worktree-hash>\`

每个受管服务维护一份 `<serviceId>.state.json`（记录 `worktree`、`serviceId`、`pid`、`startedAt`、`cmdFingerprint`、`logFile`）与日志文件 `<serviceId>.log`。
- **启动前防重与核验**：同会话优先用宿主任务句柄；跨会话读 `<serviceId>.state.json`，只要 **PID 存活且启动时间或命令行特征（`cmdFingerprint`）与记录匹配**，即视为归属已确认。已存活时返回 `already_running`；核实已退出时返回 `not_running`；仅当 PID 复用不匹配、状态缺失或权限不足时返回 `unknown` 并说明原因。
- **安全停止**：按已确认归属的宿主任务句柄或已核验的 `state.json` 优雅停止受管进程树，确认退出后返回 `stopped`（已退出返回 `not_running`）。**严禁依据裸端口、进程名或未核验 PID 误杀外部进程**。
- **查询运行中实际参数**：仅在用户明确要求且归属已核实时定向查询（Java 可用同 JDK 的 `jcmd <pid> VM.command_line`，Node 查实际业务子进程），展示前脱敏，禁止枚举整机进程或环境变量。

## 查看日志与启动排障

- 启动后台服务时，将 `stdout` 与 `stderr` 重定向到本机状态目录下的 `<serviceId>.log`；启动成功（`started`）或失败回执均附 `logFile` 路径。
- **查看日志**：按用户请求读取 `<serviceId>.log` 最近 N 行（默认 100 行）；若服务启动后短时退出，自动拉取日志末尾关键错误行并返回退出原因。
- **强制脱敏**：向用户展示任何日志、启动命令或环境变量前，必须对 `Bearer` / `Basic` Token、`password` / `secret` / `api_key`、URL/JDBC 凭据及私钥块做脱敏掩码。
- **运行态与就绪态分离**：`running` 仅代表受管进程存活。用户询问“是否就绪”或排查启动问题时，按需探测端口监听（标明 `port_listening`）或健康端点（标明 `ready`），并说明检查依据，不将进程存活等同于业务就绪。

<!-- === 团队说明（刷新时保留此行及以下内容）=== -->
