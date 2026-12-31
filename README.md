# ASM Skills

用自然语言发现、登记、构建、启停和查询 Spring Boot 与 Node.js 服务。模型从项目文件判断入口，宿主调用项目的原生工具。Skills 独立于 MCP，安装、初始化和管理纯 Java 项目都无需 Node.js。Node.js 仅由选用它的业务项目或可选安装器使用。

## 安装与接入

把整个 [`app-services-init` 文件夹](app-services-init/)复制到宿主的用户技能目录，保留模板子目录。

| 宿主 | 用户安装位置 | 业务项目生成位置 |
| --- | --- | --- |
| Codex | `~/.agents/skills/app-services-init/` | `.agents/skills/app-services/` |
| Claude Code | `~/.claude/skills/app-services-init/` | `.claude/skills/app-services/` |

也可在本仓库根目录用第三方安装器执行 `npx skills add ./app-services-init -g -a codex`。Claude Code 把最后一项换成 `claude-code`。

在宿主中打开业务项目。首次接入时说“用 app-services-init 初始化本项目的服务管理”，全量刷新时说“用 app-services-init 全量刷新本项目的服务清单”。宿主会报告文件位置、实际服务键和待解决项。

初始化默认在上表的业务项目目录下交付两个文件，可随项目共享。

- `SKILL.md` 原样复制[固定模板](app-services-init/templates/app-services.md)，团队说明可附在模板之后。
- `services.json` 是 v1 清单，用实际服务键登记入口。项目可用 `runtimeDefaults` 设默认工具，服务可用 `runtime` 逐字段覆盖。Java 的附加 JVM 参数写在 `jvmArgs`，Node 的默认包脚本写在 `entry.script`。

构建产物由项目工具生成，运行实例的任务归属由宿主在启动时管理。

## 日常使用

在业务项目里先说“用 app-services 列出本项目的服务”。下面的 `api` 和 `@team/web` 是示例，使用时换成列出的实际服务键，目录和脚本名也换成项目中的实际值。

| 想做什么 | 可以这样说 |
| --- | --- |
| 看配置或实际参数 | “查看 api 的运行环境和下次启动参数” / “核对正在运行的受管实例 api 的实际启动参数” |
| 构建、启动、停止 | “编译 api” / “启动 api 和 @team/web” / “停止 api 和 @team/web” |
| 查询状态 | “查询 api 的状态” / “查看全部服务状态” |
| 补录漏扫的服务 | “把未登记的 apps/jobs 补录到服务清单” |
| 查看或切换 Node 模式 | “查看 @team/web 的启动模式” / “以后默认用 dev:local 启动 @team/web” / “这次用 start 启动 @team/web” |
| 修改或恢复单服务工具 | “只让 api 的运行 JDK 用 JDK 17” / “让 api 的运行 JDK 恢复项目默认” |
| 设置或归并项目默认 | “把项目默认运行 JDK 设为 17” / “把共同环境收为项目默认” |

查询只读。补录、刷新、改默认模式或改工具绑定会按需写清单。编译、启动和停止须明确指定至少一个服务，对已登记服务直接执行请求。一次性模式只影响这次启动。Java 用选定的 `java` 启动已有的匹配 JAR，并应用 `jvmArgs`。Node 由所选包管理器运行包脚本。

当前实际参数只查归属已核实的受管实例。无法核实任务归属时，状态返回 `unknown` 并说明原因。`running` 表示受管实例存活，业务就绪需单独确认。

采用 [Apache License 2.0](LICENSE)。
