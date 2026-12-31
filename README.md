# ASM Skills

用自然语言发现、登记、构建、启停、查看日志和排障 Spring Boot 与 Node.js 服务。模型从项目文件判断入口，宿主直接调用项目原生工具。Skills 独立于 MCP，安装、初始化和管理纯 Java 项目均无需 Node.js（Node.js 仅由选用它的业务项目或可选安装器/本仓开发自检使用）。

## 安装与接入

将整个 [`app-services-init` 文件夹](app-services-init/) 复制到宿主的用户技能目录，保留其中的 `templates/` 子目录（该分发目录 100% 纯 Markdown，零第三方依赖）：

| 宿主 | 用户安装位置 | 业务项目生成位置 |
| --- | --- | --- |
| Codex | `~/.agents/skills/app-services-init/` | `.agents/skills/app-services/` |
| Claude Code | `~/.claude/skills/app-services-init/` | `.claude/skills/app-services/` |

也可在本仓库根目录使用第三方安装器：`npx skills add ./app-services-init -g -a codex`（Claude Code 将最后一项换为 `claude-code`）。

在宿主中打开业务项目，首次接入说“用 app-services-init 初始化本项目的服务管理”，全量刷新说“用 app-services-init 全量刷新本项目的服务清单”。初始化默认在业务项目下交付两个可提交共享的文件：

- `SKILL.md`：复制自[固定模板](app-services-init/templates/app-services.md)（带版本标记与固定分隔线 `<!-- === 团队说明（刷新时保留此行及以下内容）=== -->`，后续刷新只更新分隔线以上内容，原样保留团队说明）。
- `services.json`：v1 服务清单（可参考 [examples/services.example.json](examples/services.example.json)），支持项目级 `runtimeDefaults`、服务级 `runtime` 覆盖、Java `jvmArgs` 与 Node 默认脚本 `entry.script`。

本机运行态与日志**绝不写入 Git 工作区**，统一按工作树路径哈希存放在本机缓存目录（POSIX：`~/.cache/asm-skills/<hash>/`，Windows：`%LOCALAPPDATA%\asm-skills\<hash>\`），通过 `<serviceId>.state.json`（PID + 启动时间/命令行特征核验）与 `<serviceId>.log` 支持跨会话查状态、看日志与安全停止。

## 日常使用

在业务项目里先说“用 app-services 列出本项目的服务”，再用返回的实际服务键操作（下表以 `api` 和 `@team/web` 为例）：

| 想做什么 | 可以这样说 |
| --- | --- |
| 看配置或实际参数 | “查看 api 的运行环境和启动参数” / “核对正在运行的受管实例 api 的实际启动参数” |
| 构建、启动、停止 | “编译 api” / “启动 api 和 @team/web” / “停止 api 和 @team/web” |
| 查询状态与就绪 | “查询 api 的状态” / “查看全部服务状态” / “检查 api 是否已就绪” |
| 查看日志与排障 | “查看 api 最近 100 行日志” / “排查 api 启动失败原因” |
| 补录漏扫的服务 | “把未登记的 apps/jobs 补录到服务清单” |
| 查看或切换 Node 模式 | “查看 @team/web 的启动模式” / “以后默认用 dev:local 启动 @team/web” / “这次用 start 启动 @team/web” |
| 修改或恢复单服务工具 | “只让 api 的运行 JDK 用 JDK 17” / “让 api 的运行 JDK 恢复项目默认” |
| 设置或归并项目默认 | “把项目默认运行 JDK 设为 17” / “把共同环境收为项目默认” |

`running` 仅表示受管进程存活，询问就绪时按需探测端口监听（`port_listening`）或健康端点（`ready`）并给出依据；归属无法核实时返回 `unknown`，严禁误杀外部进程；所有日志与参数展示前均强制脱敏。

## 本仓维护自检

`app-services-init/` 分发目录保持纯 Markdown 零依赖。本仓库根目录提供零第三方依赖的维护自检测试，修改模板或文档后可执行：

```bash
node --test test/verify.test.mjs
```

采用 [Apache License 2.0](LICENSE)。
