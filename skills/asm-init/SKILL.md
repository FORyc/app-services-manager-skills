---
name: asm-init
description: 用户级初始化与维护入口：在项目根沿用 .agents/skills/_asm-core/（或 .claude/skills/_asm-core/）生成与维护 services.json 及可选 rules/*.md，只管服务清单，不改业务代码。
---

# 初始化与维护项目服务（asm-init）

读取并遵循 [references/core.md](references/core.md)。本 Skill 安装在用户级目录，与同级的 `asm-status`、`asm-build`、`asm-start`、`asm-stop`、`asm-logs` 配套使用——**初始化完成后当前会话即可直接调用其余 5 个入口，无需重开会话**。严禁修改任何业务源码或项目构建脚本。

支持命令式与自然语言：`/asm-init`、`/asm-init refresh`、“补录 apps/jobs”、“给 pino-ent-svc 加别名企业端”、“把项目默认运行 JDK 设为 17”。

## 执行步骤
1. **定位项目根与 `_asm-core/` 路径**：确定当前项目根目录（`projectRoot`）。项目清单固定沿用 `_asm-core/services.json`（不新增仓库根目录顶层目录）：若项目已存在 `.agents/skills/_asm-core/` 或 `.claude/skills/_asm-core/` 则直接沿用；新建时默认写入当前宿主对应的 `<skillsRoot>/_asm-core/services.json`（Codex 为 `.agents/skills/_asm-core/`，Claude Code 为 `.claude/skills/_asm-core/`）。若仅存在更老的 `app-services/services.json`，先询问或按用户指示迁移已有字段。
2. **扫描与核验入口**：只读扫描候选，**同时兼容两类 IDEA 运行配置**，按优先级读取：共享配置（`.run/*.xml` → `.idea/runConfigurations/*.xml`）优先，缺失时自动回退读取 `.idea/workspace.xml` 的 `RunManager`（跳过 default/temporary 配置），并核验 Maven/Gradle 构建文件、Boot/Kotlin 启动类、基础 properties/YAML 及 `package.json`/锁文件。可一并提取可确定的可选 `port`、`healthPath`、`readyPattern` 与 `launchMode`（检测到 Pandora Boot/HSF 时标 `"classpath"`）。命中 `.idea/workspace.xml` 时直接登记引用，不向 `services.json` 抄写敏感值。
3. **提取描述初稿与保护手工备注**：首次扫描可从 `pom.xml`/`package.json` 提取 `description` 初稿；**全量刷新必须原样保留用户手工补充的 `description`、`aliases`、`port`/`healthPath`/`readyPattern` 及 `_asm-core/rules/*.md` 团队规则**。支持随时按用户指令增改单服务的 `description` 与 `aliases`（去重、非空）。
4. **核验工具与安全写入 `_asm-core/services.json`**：只读核验所需工具（`java`/`buildJava`/`maven`/`gradle`/`node` 及包管理器），不执行业务脚本、不扫描全机进程、不写敏感值。首次接入按无歧义共同证据建 `runtimeDefaults`，局部差异写服务级 `runtime`；修改默认或归并前先预演受影响服务；冲突时向用户确认，不静默猜选。有语义变化才写入（UTF-8 无 BOM、2 空格缩进），不自动恢复已知删除项。`_asm-core/` 内**不放** `SKILL.md`，不占斜杠菜单。
5. **交付核对**：重读核验 `_asm-core/services.json`，汇报清单路径、实际服务键（含 `modulePath`/`description`/`aliases`/`port`）、工具来源及待解决项（展示前脱敏）；对 `idea-run` 服务显式标明参数实时来自对应 XML。提示用户可直接在当前会话运行 `/asm-status`（Codex 为 `$asm-status`），如需按动作定制团队规则可创建 `_asm-core/rules/<status|build|start|stop|logs>.md`。
