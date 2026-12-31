---
name: asm-build
description: 调用项目原生 Maven、Gradle 或 Node 包管理器编译构建指定服务。
---

# 编译构建服务（asm-build）

按 [../asm-init/references/core.md](../asm-init/references/core.md) 定位并读取当前工作树的 `_asm-core/services.json`（不存在则提示先执行 `/asm-init` 或 `$asm-init`）；若存在 `_asm-core/rules/build.md` 则一并遵循。

支持命令式与自然语言：`/asm-build <target...>`、“编译 api”、“构建企业端和前端”。至少指定一个目标。

## 执行步骤
1. 按公共匹配优先级解析目标，仅核验构建所需工具（`buildJava`/`maven`/`gradle` 或 `node`/包管理器）。
2. **Maven**：先确认当前项目已知运行中的 Java 服务均已停止（否则仅做静态检查并提醒用户）；独立模块在自身目录执行 `package`，reactor 子模块在根执行 `-pl <modulePath> -am package`。
3. **Gradle**：在构建根执行目标模块的 `bootJar`。
4. **Node**：在包目录使用核验后的包管理器执行 `run build`（依赖需已就绪）。
5. 构建成功后报告 `built` 与关键产物路径；失败时附脱敏错误摘要，批量场景继续其余目标。
