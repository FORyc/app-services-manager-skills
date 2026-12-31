---
name: asm-init
description: 用户级初始化与维护入口：在业务项目沿用 .agents/skills/_asm-core/（或 .claude/skills/_asm-core/）生成与维护 services.json 及可选 rules/*.md，支持全量刷新、补录服务、增改描述/别名与调整 JDK/Node 工具配置。
---

# 初始化与维护项目服务（asm-init）

读取并遵循 [references/core.md](references/core.md)。本 Skill 安装在用户级目录，与同级的 `asm-status`、`asm-build`、`asm-start`、`asm-stop`、`asm-logs` 配套使用——**初始化完成后当前会话即可直接调用其余 5 个入口，无需重开会话**。

支持命令式与自然语言：`/asm-init`、`/asm-init refresh`、“补录 apps/jobs”、“给 pino-ent-svc 加别名企业端”、“把项目默认运行 JDK 设为 17”。

## 执行步骤
1. **定位工作树与 `_asm-core/` 路径**：定位真实 Git 工作树根（非 Git 项目用用户明确的项目根）。项目清单固定沿用 `_asm-core/services.json`（不新增仓库根目录顶层目录）：若项目已存在 `.agents/skills/_asm-core/` 或 `.claude/skills/_asm-core/` 则直接沿用；新建时默认写入当前宿主对应的 `<skillsRoot>/_asm-core/services.json`（Codex 为 `.agents/skills/_asm-core/`，Claude Code 为 `.claude/skills/_asm-core/`）。若仅存在更老的 `app-services/services.json`，先询问或按用户指示迁移已有工具路径、`jvmArgs`、`description` 与 `aliases`。
2. **扫描与核验入口**：只读扫描候选（显式包含 `.run/` 与 `.idea/runConfigurations/`），核验 Maven/Gradle 构建文件、Boot/Kotlin 启动类、基础 properties/YAML、共享 IDEA XML 及 `package.json`/workspace/锁文件。跳过私有配置（不把 `.idea/workspace.xml` 写入 `services.json`）、旧 MCP YAML、依赖、产物与库模块；定向补录仅查目标模块。若某服务缺少共享 `.run/*.run.xml` 但在 `.idea/workspace.xml` 中存在运行配置，须在「待解决项」中明确提醒用户（建议在 IDEA 勾选 Store as project file 导出共享 XML，或经用户确认后将非敏感 `VM_PARAMETERS` 写入 `jvmArgs`）。
3. **提取描述初稿与保护手工备注**：首次扫描可从 `pom.xml`/`package.json` 提取 `description` 初稿；**全量刷新必须原样保留用户手工补充的 `description`、`aliases` 及 `_asm-core/rules/*.md` 团队规则**。支持随时按用户指令增改单服务的 `description` 与 `aliases`（去重、非空）。
4. **核验工具与安全写入 `_asm-core/services.json`**：只读核验所需工具（`java`/`buildJava`/`maven`/`gradle`/`node` 及包管理器），不执行业务脚本、不扫描全机进程、不写敏感值。首次接入按无歧义共同证据建 `runtimeDefaults`，局部差异写服务级 `runtime`；修改默认或归并前先预演受影响服务；冲突时向用户确认，不静默猜选。有语义变化才写入（UTF-8 无 BOM、2 空格缩进），不自动恢复已知删除项。`_asm-core/` 内**不放** `SKILL.md`，不占斜杠菜单。
5. **交付核对**：重读核验 `_asm-core/services.json`，汇报清单路径、实际服务键（含 `modulePath`/`description`/`aliases`）、工具来源及待解决项（展示前脱敏）；对 `idea-run` 服务显式标明「JVM 与 profile 参数实时来自对应 `.run/*.run.xml`」。提示用户可直接在当前会话运行 `/asm-status`（Codex 为 `$asm-status`），如需按动作定制团队规则可创建 `_asm-core/rules/<status|build|start|stop|logs>.md`。
