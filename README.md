# ASM Skills

用自然语言发现、登记、构建、启停和查询 Spring Boot 与 Node.js 服务。模型从项目文件判断入口，宿主调用项目的原生工具。Skills 独立于 MCP，安装、初始化和管理纯 Java 项目都无需 Node.js。Node.js 仅由选用它的业务项目或可选安装器使用。

## 安装与接入

把整个 [`app-services-init` 文件夹](app-services-init/)复制到宿主的用户技能目录，保留模板子目录。

| 宿主 | 用户安装位置 | 业务项目生成位置 |
| --- | --- | --- |
| Codex | `~/.agents/skills/app-services-init/` | `.agents/skills/app-services/` |
| Claude Code | `~/.claude/skills/app-services-init/` | `.claude/skills/app-services/` |

也可在本仓库根目录用第三方安装器执行 `npx skills add ./app-services-init -g -a codex`。Claude Code 把最后一项换成 `claude-code`。

打开业务项目，说“初始化本项目的服务管理”。宿主复制[固定模板](app-services-init/templates/app-services.md)为项目级 `SKILL.md`，在 `services.json` 登记入口和已核验的工具路径，并报告版本、来源与待解决项。Java 和 Node 都可按工具继承项目默认，服务只记录例外。这两个文件可随业务代码共享。工具路径优先使用项目 Wrapper 或受限的环境目录引用，保存个人绝对路径前先确认。

已有项目可说“刷新本项目的服务清单”。旧服务工具绑定会保留，也可明确要求“把共同环境收为项目默认”，核验后再归并。切换旧 Node 入口前，宿主核对旧说明和实例状态，无法核实时请用户判断。

## 日常使用

- “列出本项目的服务”“查看 api 的运行环境和启动参数”。
- “把项目默认运行 JDK 设为……”“只让 legacy 用 JDK 8”“让 legacy 的运行 JDK 恢复项目默认”。
- “把 apps/worker 加进来并编译”“编译 api 和 web”。
- “启动 api 和 web”“查询 api 状态”“查看全部服务状态”“停止 api”。
- “查看 web 的启动模式”“以后默认用 dev:local 启动 web”“这次用 start 启动 web”。

后台启停和状态查询需要宿主能核验任务归属。无法核实时，Skill 返回 `unknown` 并说明原因。服务就绪单独确认。

采用 [Apache License 2.0](LICENSE)。
