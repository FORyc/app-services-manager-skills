---
name: app-services-init
description: 首次接入或刷新 Spring Boot 和 Node.js 服务的入口与工具路径，安装项目级 app-services Skill，并按请求补录服务或构建。
---

# 初始化或刷新项目服务

1. **定位工作树与目标目录**：从当前目录定位真实 Git 工作树根（非 Git 项目使用用户明确的项目根）。查找宿主的项目技能目录（Codex 为 `.agents/skills/app-services/`，Claude Code 为 `.claude/skills/app-services/`）。目录或已有清单归属不明时先确认。
2. **扫描与核验入口**：读取本安装目录内的[项目模板](templates/app-services.md)，按其中“发现规则与清单 v1”扫描候选（显式包含 `.run/` 与 `.idea/runConfigurations/`），逐一核验 Maven/Gradle 构建文件、Boot/Kotlin 启动类、基础 properties/YAML、共享 IDEA XML 与 `package.json`/workspace/锁文件。跳过私有配置（如 `.idea/workspace.xml`）、旧 MCP YAML、依赖、产物与库模块；补录时仅检查目标模块或包。
3. **核验运行工具与参数来源**：按模板解析并只读核验所需工具（`java`、`buildJava`、`maven`、`gradle`、`node` 及包管理器）与下次启动参数。不执行项目脚本探测、不扫描全机进程或环境、不写入任何敏感值。
4. **建立或更新 `services.json`**：首次接入按无歧义的共同证据建立 `runtimeDefaults`，局部差异写入服务级 `runtime`；冲突时保留可核实例外或请用户确认，不静默猜选。刷新时保留已有有效服务键、用户显式覆盖与已知删除项，仅补齐新增服务或缺失路径。归并共同环境前先预演受影响服务。有语义变化才写盘（UTF-8 无 BOM、2 空格缩进）。
5. **写入或升级项目 `SKILL.md`**：按下方“模板升级与团队说明保留”规则写入或更新同目录 `SKILL.md`，确保可随项目共享。
6. **交付核对**：重读生成文件核对 frontmatter、服务键与有效路径，向用户报告两个文件的项目相对路径、实际服务键、变更摘要、核验到的工具来源（服务覆盖 / 项目默认 / 原生发现）及待解决项（展示前对个人路径与敏感值脱敏），并给出一句可直接使用的日常示例（如“用 app-services 列出本项目的服务”）。若用户同时明确要求构建或启动，接入后按模板执行。

## 模板升级与团队说明保留

- 模板顶部带有版本标记 `<!-- asm-services-template: v1.1 -->`，尾部带有固定分隔线 `<!-- === 团队说明（刷新时保留此行及以下内容）=== -->`。
- **首次接入**：直接原样复制 [templates/app-services.md](templates/app-services.md) 为项目 `SKILL.md`。
- **刷新升级**：若已有项目 `SKILL.md` 包含固定分隔线 `<!-- === 团队说明（刷新时保留此行及以下内容）=== -->`，仅用最新模板替换分隔线**以上**的内容，**原样保留分隔线及以下全部团队说明**。
- **旧版或手写文件**：若已有项目 `SKILL.md` 缺少上述固定分隔线（包括早期纯 Markdown 模板或用户手写文件），不要静默覆盖，先列出差异并请用户确认如何保留原有手改内容。旧脚本、Schema、状态文件等历史资产保持原样，不自动执行或清理。
