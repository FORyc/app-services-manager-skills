---
name: asm-start
description: 启动或重启指定的 Spring Boot 或 Node.js 服务，支持 idea-run 实时读 XML、JAR/classpath 双启动模式、Node 一次性脚本覆盖与本机日志落盘。
---

# 启动或重启服务（asm-start）

按 [../asm-init/references/core.md](../asm-init/references/core.md) 定位并读取当前工作树的 `_asm-core/services.json`（不存在则提示先执行 `/asm-init` 或 `$asm-init`）；若存在 `_asm-core/rules/start.md` 则一并遵循。

支持命令式与自然语言：`/asm-start <target...>`、`/asm-start <node-target> <script>`（一次性脚本覆盖）、`/asm-start restart <target>`、“启动企业端”。

## 执行步骤
1. 按公共匹配优先级解析目标，并按跨会话归属核验检查是否已在运行：普通启动若已存活直接返回 `already_running`；`restart` 先按安全停止规则优雅停止受管进程树再启动。
2. **Spring Boot**：若 `entry.kind` 为 `idea-run`，须实时读取 `entry.file` 中的 `ACTIVE_PROFILES`（转 `-Dspring.profiles.active=...`）、`VM_PARAMETERS`、`PROGRAM_PARAMETERS`、`WORKING_DIRECTORY` 与 `envs`。按 `launchMode` 选择启动方式：
   - **普通模式（`jar`）**：从 `target/` 或 `build/libs/` 匹配唯一可执行 Boot JAR，使用选定 `java` 依次传入源 VM 参数、`jvmArgs`、`-jar <JAR>` 与应用参数；拒绝覆盖入口的 `-jar`/`-m`/`--module`/`--source`。
   - **Classpath 直启模式（`classpath`）**：当声明 `"launchMode": "classpath"`、检测到 Pandora Boot/HSF 依赖或 Fat JAR 报缺 `*.sar` 时，复用 `app-services-manager-mcp` 的 Java 直启方案：
     1. **Maven DFS 保序**：同命令跑 `dependency:tree -Dscope=runtime` 与 `dependency:build-classpath -DincludeScope=runtime`，将 `target/classes` 置顶并按 `dependency:tree` 深度优先顺序重排 JAR（禁止直接用 `dependency:build-classpath` 的 HashSet 乱序输出，避免如 `netty-all` 与 `netty-common` 错位触发 `IncompatibleClassChangeError`）；
     2. **运行时依赖清洗**：剔除测试包（`*-test*.jar`、`junit*`、`mockito*`、`spring-test`、`spring-boot-starter-test`、`jsonassert`、`pandora-boot-test` 等），并打破 SLF4J/log4j 冲突循环（存在 `logback-classic` 时剔除其余 SLF4J 绑定；存在 `log4j-over-slf4j` 时剔除 `slf4j-log4j12`/`slf4j-reload4j`/`log4j`）；
     3. **Manifest 短路径直启**：在本机状态目录生成标准 `MANIFEST.MF` JAR（`file:///` URL、目录以 `/` 结尾、UTF-8 72 字节折行、Stored ZIP），以 `java <VM 参数> <jvmArgs> -cp <manifest.jar> <mainClass> <应用参数>` 直启主类（Windows 强制走 Manifest 避开 8191 字符限制）。
3. **Node**：在包目录用核验后的包管理器执行 `run <script>`（支持本次一次性覆盖，不改写 `_asm-core/services.json`）。
4. 将 `stdout`/`stderr` 重定向到本机状态目录下的 `<serviceId>.log`，写入 `<serviceId>.state.json`（含 `worktree`/`serviceId`/`pid`/`startedAt`/`cmdFingerprint`/`logFile`）。
5. 确认短时存活后报告 `started` 与 `logFile`（注：`running` 不等于业务就绪）；若短时退出则自动拉取日志末尾脱敏错误行报告失败原因。
