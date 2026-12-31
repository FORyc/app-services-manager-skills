---
name: asm-init
description: 首次初始化或刷新项目服务管理，安装 _asm-core 公共底座与 5 个 asm-* 功能 Skill，补录服务、增改服务描述/别名或调整 JDK/Node 工具配置。
---

# 初始化与维护项目服务（asm-init）

支持命令式与自然语言调用，如 `/asm-init`、`/asm-init refresh`、“补录 apps/jobs”、“给 pino-ent-svc 加别名企业端”、“把项目默认运行 JDK 设为 17”。

1. **定位工作树与技能目录**：从当前目录定位真实 Git 工作树根（非 Git 项目使用用户明确的项目根）。确定宿主的项目技能根目录（Codex 为 `.agents/skills/`，Claude Code 为 `.claude/skills/`）；目录或已有清单归属不明时先确认。
2. **扫描与核验入口**：读取本目录 [templates/_asm-core/core.md](templates/_asm-core/core.md) 了解 `services.json` v1 规范。只读扫描候选（显式包含 `.run/` 与 `.idea/runConfigurations/`），核验 Maven/Gradle 构建文件、Boot/Kotlin 启动类、基础 properties/YAML、共享 IDEA XML 及 `package.json`/workspace/锁文件。跳过私有配置（如 `.idea/workspace.xml`）、旧 MCP YAML、依赖、产物与库模块；定向补录时只检查目标模块。
3. **提取描述初稿与保护手工备注**：首次扫描可从 `pom.xml` 或 `package.json` 提取 `description` 初稿；**全量刷新时必须原样保留用户手工补充的 `description` 与 `aliases`**。支持随时按用户指令增改单服务的 `description` 与 `aliases`（去重、非空）。
4. **核验工具与安全写入 `_asm-core/services.json`**：只读核验所需工具（`java`、`buildJava`、`maven`、`gradle`、`node` 及包管理器），不执行业务脚本、不扫描全机进程、不写敏感值。首次接入按无歧义共同证据建 `runtimeDefaults`，局部差异写服务级 `runtime`；修改默认或归并前先预演受影响服务；冲突时向用户确认，不静默猜选。有语义变化才写入（UTF-8 无 BOM、2 空格缩进），不自动恢复已知删除项。
5. **发布或升级 `_asm-core/core.md` 与 5 个 `asm-*` 功能入口**：
   - 将 [templates/_asm-core/core.md](templates/_asm-core/core.md) 同步到 `<skillsRoot>/_asm-core/core.md`（该目录**不放** `SKILL.md`，不占斜杠菜单）。
   - 将 5 个功能模板（[asm-status](templates/asm-status/SKILL.md)、[asm-build](templates/asm-build/SKILL.md)、[asm-start](templates/asm-start/SKILL.md)、[asm-stop](templates/asm-stop/SKILL.md)、[asm-logs](templates/asm-logs/SKILL.md)）分别同步到 `<skillsRoot>/asm-*/SKILL.md`。
   - **团队说明保留规则**：每个模板顶部带 `<!-- asm-skill-template: v2.0 -->`，尾部带固定分隔线 `<!-- === 团队说明（刷新时保留此行及以下内容）=== -->`。刷新时若目标文件含该分隔线，仅替换分隔线**以上**内容，**原样保留分隔线及以下全部团队说明**；缺少分隔线的旧版或手写文件不静默覆盖，先请用户确认。
6. **交付核对**：重读核验 `_asm-core/services.json` 与 5 个 `SKILL.md`，汇报生成路径、实际服务键（含 `modulePath`/`description`/`aliases`）、工具来源及待解决项（展示前脱敏），并提示可用 `/asm-status`（或 `$asm-status`）查看清单。
