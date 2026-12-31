# ASM Skills

用命令式入口或自然语言管理 Spring Boot 与 Node.js 服务的全生命周期（初始化、状态与就绪查询、编译构建、启停、日志排障）。采用 **「6 个用户级全局 Skill + 业务仓沿用 `_asm-core/` 纯数据与按动作定制」** 架构，**100% 纯 Markdown 分发、纯 Java 项目零 Node.js 依赖**。

> **为什么 6 个 Skill 全装在用户级？**
> Codex CLI 与 Claude Code 仅在会话启动时扫描加载 Skill 菜单。全量装在用户级后，在新项目里跑完 `/asm-init`（或 `$asm-init`）的**下一秒**，当前会话即可直接调用 `/asm-status`、`/asm-start`、`/asm-logs`，**无需重开会话**；同时业务仓沿用 `.agents/skills/_asm-core/`（或 `.claude/skills/_asm-core/`），不在仓库根目录新增额外隐藏目录。

## 安装（一次装全 6 个入口）

### 方式一：`npx skills` 一键安装（推荐）

```bash
# 从当前仓库根目录安装（Codex CLI）
npx skills add ./skills -g -a codex

# Claude Code
npx skills add ./skills -g -a claude-code
```

也可直接从 GitHub 远程安装：

```bash
npx skills add https://github.com/FORyc/app-services-manager-skills/tree/main/skills -g -a codex
```

### 方式二：纯手动复制（无 Node.js 环境）

将 [`skills/`](skills/) 下的 **6 个文件夹**（`asm-init`、`asm-status`、`asm-build`、`asm-start`、`asm-stop`、`asm-logs`，保留 `asm-init/references/core.md`）复制到对应用户技能目录：
- **Codex CLI**：`~/.agents/skills/`（Windows：`C:\Users\Admin\.agents\skills\`）
- **Claude Code**：`~/.claude/skills/`（Windows：`C:\Users\Admin\.claude\skills\`）

## 业务项目内目录结构（沿用 `_asm-core/`，不新增根顶层目录）

在业务项目内运行 `/asm-init`（Codex 为 `$asm-init`），仅保留 `_asm-core/`（不含 `SKILL.md`，不占菜单；6 个全局 Skill 按 `.agents/skills/_asm-core/` → `.claude/skills/_asm-core/` 顺序自动查找）：

```text
.agents/skills/_asm-core/   # Claude Code 为 .claude/skills/_asm-core/
├── services.json           # 全项目唯一服务清单（参考 examples/services.example.json）
└── rules/                  # 可选：按动作独立定制团队规则，随 Git 共享
    ├── status.md
    ├── build.md
    ├── start.md
    ├── stop.md
    └── logs.md
```

- **精准服务识别**：每个服务可在 [examples/services.example.json](examples/services.example.json) 中配置 `description` 与 `aliases`（如 `"aliases": ["企业端", "商户后台"]`），匹配优先级为 `服务键 → aliases / modulePath → description`；多候选列出清单不瞎猜，全量刷新原样保留手工备注。
- **IDEA 配置实时读取**：`idea-run` 服务启动与查环境时实时读取 `.run/*.run.xml` 中的 `ACTIVE_PROFILES`、`VM_PARAMETERS`、`PROGRAM_PARAMETERS`、`WORKING_DIRECTORY`、`envs`；同时兼容 `.run/*.xml`、`.idea/runConfigurations/*.xml` 与本机 `.idea/workspace.xml`（共享配置优先，只存引用不落盘敏感值；换机缺失时自动回退并提示）。
- **双启动模式（JAR / Classpath Manifest）**：普通 Spring Boot 走可执行 Boot JAR；检测到 Pandora Boot / HSF 等需容器启动的 Java 项目时自动切换 `classpath` 直启主类模式，按 Maven `runtime` DFS 依赖树保序并自动清洗测试包与 SLF4J/log4j 冲突，通过 72 字节 RFC 折行 Manifest JAR 避开 Windows 命令行超长限制。
- **本机运行态隔离**：`<serviceId>.state.json` 与 `<serviceId>.log` 统一写入本机缓存目录（POSIX `~/.cache/asm-skills/<hash>/`，Windows `%LOCALAPPDATA%\asm-skills\<hash>\`），绝不污染 Git 工作区。

## 日常使用速查（命令式 / 自然语言均支持）

| 入口 | 读写属性 | 命令式示例（Codex 把 `/` 换为 `$`） | 自然语言示例 |
| --- | --- | --- | --- |
| `asm-init` | 写清单 | `/asm-init` · `/asm-init refresh` | “给 pino-ent-svc 加别名企业端” / “只让 legacy 用 JDK 8” |
| `asm-status` | 严格只读 | `/asm-status` · `/asm-status api` · `/asm-status env api` | “查看全部服务状态” / “检查企业端是否已就绪” |
| `asm-build` | 写产物 | `/asm-build api` | “编译企业端和前端” |
| `asm-start` | 运行态 | `/asm-start api` · `/asm-start web start` · `/asm-start restart api` | “启动企业端” / “这次用 start 启动前端” |
| `asm-stop` | 运行态 | `/asm-stop api` · `/asm-stop all` | “停止企业端和前端” |
| `asm-logs` | 严格只读 | `/asm-logs api 200` · `/asm-logs error api` | “查看企业端最近 100 行日志” / “排查 api 启动失败原因” |

## 本仓维护自检

`skills/` 分发目录保持 100% 纯 Markdown 零依赖。本仓库根目录提供零第三方依赖的维护自检脚本：

```bash
node --test test/verify.test.mjs
```

采用 [Apache License 2.0](LICENSE)。
