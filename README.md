# ASM Skills

项目级 `app-services` 用于管理 Spring Boot 和 Node.js 服务，可独立于 MCP 使用。新项目只需一人安装初始化器，已接入项目的成员检出仓库即可直接使用。

在业务项目里可以直接这样说。

> 把 apps/worker 加进来并编译

已登记的服务只需一句。

> 编译 worker

Node.js 服务有多个启动脚本时，初始化会请你选一个默认值。以后可以说“查看 worker 的启动模式”“以后默认用 dev:local 启动 worker”，也可以说“这次用 start 启动 worker”。已运行的服务会继续使用原模式，切换前先停止。

## 安装与接入

在含有 `app-services-init/scripts/init.mjs` 的本仓库工作分支根目录运行以下命令。使用 Claude Code 时，将 `codex` 换成 `claude-code`。

~~~sh
npx skills add ./app-services-init -g -a codex
~~~

切换到业务仓库根目录，在对应宿主中说“初始化本项目的服务管理”。将生成的 `.agents/skills/app-services/`（Codex）或 `.claude/skills/app-services/`（Claude Code）随业务代码提交。以后服务有变动时，说“刷新本项目的服务清单”。

项目级 Skill 的正文由初始化脚本按[仓库模板](app-services-init/templates/app-services.md)生成。脚本填入宿主的相对命令路径，并按服务类型选用 Java 或 Node.js 说明。有歧义时，宿主和用户只需选定真实服务入口，选择结果记录在 `services.json` 中。

安装时，`npx` 调用的第三方工具 `skills` 1.12.2 要求 Node.js 22.20.0 或更高版本。安装完成后，初始化脚本和项目管理脚本使用 Node.js 20 或更高版本。开发机使用 Node.js 20 时，把上面命令中的 `skills` 换成 `skills@1.5.18`，即可用同一套 Node.js 安装、初始化和管理服务。等远程 `main` 包含完整实现后，可在任意目录把命令中的本地路径换成 `FORyc/app-services-manager-skills`。

## 能做什么

| 功能 | 在项目中的用法 |
|---|---|
| 发现与刷新 | 识别 Maven、Gradle、共享 IDEA 启动配置和 Node.js 包脚本。Java 优先以模块的 Spring 应用名登记，同模块不同名的共享启动配置各有服务键。刷新时保留有效的服务键、已选入口、JVM 参数和生成段外的团队说明。遇到歧义或手改冲突时会提示。 |
| 列出与解析 | `list` 列出服务键，`resolve api` 查看该服务当前使用的模块、入口和参数。 |
| 只读状态 | `status api` 查单项，`status` 查清单全部服务。`running` 表示受管进程存活，业务就绪需另行确认。`not_running` 表示当前工作树中该服务没有运行中的受管实例。无法核实时返回 `unknown` 并说明原因。 |
| 构建 | `build api web` 依次执行模块的 Maven `package`、Gradle `bootJar` 或 Node.js 包的 `build` 脚本。构建成功后可单独执行 `start`。 |
| 启动与停止 | `start api`、`stop api` 操作单项，也可传入多个服务键。批量操作按输入顺序去重，一项失败仍处理后续项。实例按真实工作树和服务键隔离。 |
| 应用 JVM 参数 | 在项目级 `services.json` 的 `services.<id>.jvmArgs` 中填写附加参数。启动时，这些参数接在源 VM 参数之后，按顺序逐项传给实际运行服务的 Java 进程，保留重复项和参数内的空格。 |

入口明确时，宿主会按请求补录并编译目标服务。初始化会登记同一 Java 模块的各个不同名共享配置。按目录启动或编译时，如果该目录对应多个服务键，宿主会列出候选，请你选择本次目标。详见[服务清单与补录示例](docs/format-v1.md)。

业务服务沿用项目自己的运行环境。服务需要旧版 Node.js 时，将业务用的 Node.js 和配套包管理器放在当前终端的 `PATH` 最前面，备好项目依赖，再用 Node.js 20+ 的绝对路径运行项目的 `scripts/asm.mjs`。例如，在业务仓库根目录用 PowerShell 启动 Codex 项目的服务时，可将下例中的路径和服务键换成实际值。

~~~powershell
& 'C:\tools\node-modern\node.exe' ./.agents/skills/app-services/scripts/asm.mjs start web
~~~

共享 IDEA 入口可指定本机 JDK 目录。其余 Java 服务使用 `JAVA_HOME` 指定的 JDK，未设置时从 `PATH` 查找 `java` 和 `jar`。项目需先构建与该 JDK 兼容的可执行 JAR。详情见[发现与运行条件](docs/initialization-flow.md)、[清单格式与参数](docs/format-v1.md)。

## 开发与许可

在本 Skills 仓库根目录运行 `npm ci` 和 `npm test`。开发依赖仅用于仓库测试。项目采用 [Apache License 2.0](LICENSE)，随附解析器的许可见 [sax](app-services-init/runtime/vendor/LICENSE.md) 和 [js-yaml](app-services-init/scripts/vendor/js-yaml.LICENSE)。
