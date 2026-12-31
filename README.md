# ASM Skills

用命令式入口或自然语言管理 Spring Boot 与 Node.js 服务的全生命周期（初始化、状态与就绪查询、编译构建、启停、日志排障）。采用 **「1 个用户级初始化入口 + 1 个共享底座 + 5 个高频薄功能入口」** 架构，**100% 纯 Markdown 分发、纯 Java 项目零 Node.js 依赖**。

## 安装（只需做一次）

将整个 [`asm-init/` 文件夹](asm-init/)（保留其中的 `templates/` 子目录）复制到宿主的用户技能目录：

| 宿主 | 用户安装位置 | 业务项目生成位置 |
| --- | --- | --- |
| Codex CLI | `~/.agents/skills/asm-init/` | `.agents/skills/` |
| Claude Code | `~/.claude/skills/asm-init/` | `.claude/skills/` |

也可在本仓库根目录使用第三方安装器：`npx skills add ./asm-init -g -a codex`（Claude Code 将最后一项换为 `claude-code`）。

## 初始化与项目内目录结构

在宿主中打开业务项目，运行 `/asm-init`（Codex 为 `$asm-init`）或说“用 asm-init 初始化本项目的服务管理”。初始化会在项目技能目录下生成可提交 Git 共享的结构：

```text
.agents/skills/               # Claude Code 为 .claude/skills/
├── _asm-core/                # 共享底座（无 SKILL.md，不占斜杠菜单）
│   ├── services.json         # 全项目唯一服务清单（含 description / aliases / runtimeDefaults / runtime / jvmArgs）
│   └── core.md               # 公共规则（匹配优先级、本机状态目录、跨会话归属核验、脱敏）
├── asm-status/SKILL.md       # 严格只读：列服务、查状态/就绪、查工具环境与运行中实际参数
├── asm-build/SKILL.md        # 编译构建：Maven / Gradle / Node
├── asm-start/SKILL.md        # 启动/重启：支持 Node 一次性脚本覆盖与日志落盘
├── asm-stop/SKILL.md         # 安全停止：跨会话核验进程树，严禁误杀外部进程
└── asm-logs/SKILL.md         # 严格只读：看本机日志、排障与强制脱敏
```

- **精准服务识别**：每个服务在 [examples/services.example.json](examples/services.example.json) 中均可配置 `description` 与 `aliases`（如 `"aliases": ["企业端", "商户后台"]`），匹配优先级为 `服务键 → aliases / modulePath → description`；多候选时列出清单供选择，绝不瞎猜。
- **独立定制与安全升级**：5 个 `asm-*` 入口底部均有固定分隔线 `<!-- === 团队说明（刷新时保留此行及以下内容）=== -->`，可按动作单独写团队规则；执行 `/asm-init refresh` 时仅更新分隔线以上内容，团队说明与手工补充的 `description`/`aliases` 全部原样保留。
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

`asm-init/` 分发目录保持 100% 纯 Markdown 零依赖。本仓库根目录提供零第三方依赖的维护自检脚本：

```bash
node --test test/verify.test.mjs
```

采用 [Apache License 2.0](LICENSE)。
