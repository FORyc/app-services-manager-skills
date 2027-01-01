---
name: asm-start
description: 启动、重启或编译并重启 Spring Boot / Node.js 服务，支持 idea-run 实时读 XML、零依赖脚本生成缓存 Manifest JAR、端口预检与分层就绪感知。
---

# 启动或重启服务（asm-start）

按 [../asm-init/references/core.md](../asm-init/references/core.md) 定位并读取当前项目的 `_asm-core/services.json`（不存在则提示先执行 `/asm-init` 或 `$asm-init`）；若存在 `_asm-core/rules/start.md` 则一并遵循。严禁修改任何业务源码。

支持命令式与自然语言：`/asm-start <target...>`、`/asm-start <node-target> <script>`（一次性覆盖）、`/asm-start restart <target>`、“编译并重启 internal”、“启动企业端”。

## 执行步骤
1. 按公共匹配优先级解析目标，按确定性 `<project-hash>` 核验是否已在运行：普通启动已存活返回 `already_running`；`restart` 先安全停止受管进程树；“编译并重启”先停目标、再按 `asm-build` 规则执行原生编译（不改代码）后再拉起。
2. **启动前预检**：若配置了 `port`（或 XML 中可解析端口），先检查端口是否已被外部进程占用（占用则提示，防盲启）；Java 服务未设置 `-Xmx` 时给一句内存提醒（若 `_asm-core/rules/start.md` 规定了默认堆上限则遵循）；`classpath` 模式先确认 `<moduleDir>/target/classes` 存在（缺失先提示或原生编译）。
3. **Spring Boot**：`entry.kind` 为 `idea-run` 时实时读取 `entry.file` 中的 `ACTIVE_PROFILES`、`VM_PARAMETERS`、`PROGRAM_PARAMETERS`、`WORKING_DIRECTORY`、`envs` 与启用的 `ALTERNATIVE_JRE_PATH`（Windows 默认补 `-Dfile.encoding=UTF-8`）：
   - **普通模式（`jar`）**：匹配唯一可执行 Boot JAR，以 `java <源 VM 参数> <jvmArgs> -jar <JAR> <应用参数>` 启动，拒绝覆盖入口参数。
   - **Classpath 直启模式（`classpath`）**：调用本 Skill 自带零依赖脚本——Windows 执行 `scripts/build-classpath-manifest.ps1`，POSIX 执行 `scripts/build-classpath-manifest.sh`——自动完成 `pom.xml` 指纹缓存、Maven `runtime` DFS 依赖树保序、测试/SLF4J 冲突清洗与 72 字节折行 Manifest JAR 打包，再以 `java <VM 参数> <jvmArgs> -cp <manifest.jar> <mainClass> <应用参数>` 直启主类。
4. **Node**：在包目录用核验后的包管理器执行 `run <script>`（支持本次一次性覆盖，不改写 `_asm-core/services.json`）。
5. **落盘与分层判活**：将 stdout/stderr 重定向至本机状态目录 `<serviceId>.log`（Windows 分离重定向时同时记录 `errLogFile` 为 `<serviceId>.err.log`），写入 `<serviceId>.state.json`。按日志成功关键字（`Started ... in`、`Service(pandora boot) startup in` 或 `readyPattern`）与端口监听分层等待判活（就绪标 `ready` / `port_listening`，超时仍存活标 `starting`/`running` 并附日志路径）；若中途退出，同时读 `logFile` 与 `errLogFile` 按 `firstFatalError` + 末尾报错输出脱敏摘要。
