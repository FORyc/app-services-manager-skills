---
name: asm-build
description: 调用项目原生 Maven、Gradle 或 Node 包管理器编译构建指定服务；只管构建，严禁修改任何业务代码。
---

# 编译构建服务（asm-build）

按 [../asm-init/references/core.md](../asm-init/references/core.md) 定位并读取当前项目的 `_asm-core/services.json`（不存在则提示先执行 `/asm-init` 或 `$asm-init`）；若存在 `_asm-core/rules/build.md` 则一并遵循。**红线：严禁修改任何业务源码或构建脚本，仅调用项目原生构建命令。**

支持命令式与自然语言：`/asm-build <target...>`、“编译 api”、“构建企业端和前端”。至少指定一个目标。

## 执行步骤
1. 按公共匹配优先级解析目标，仅核验构建所需工具（`buildJava`/`maven`/`gradle` 或 `node`/包管理器）。
2. **Maven**：仅需确认**目标服务自身**已停止（若在运行则提醒先停止；修改公共基础模块时顺带提醒受影响的运行中服务，不再要求全项目停服）。默认附加 `-DskipTests`（除非用户明确要求跑单测）：
   - `launchMode` 为 `"classpath"` 时优先执行更快的 `compile`（独立模块在自身目录，reactor 子模块在项目根执行 `-pl <modulePath> -am compile`）；
   - 普通 `"jar"` 模式执行 `package`（reactor 子模块执行 `-pl <modulePath> -am package`）。
3. **Gradle**：在构建根执行目标模块的 `bootJar`（或 `classes`），默认跳过单测（`-x test`，除非用户要求跑单测）。
4. **Node**：在包目录使用核验后的包管理器执行 `run build`（依赖需已就绪）。
5. 构建成功后报告 `built` 与关键产物路径；失败时附脱敏错误摘要（严禁擅自改代码修复），批量场景继续其余目标。
