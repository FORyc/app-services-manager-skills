# ASM Skills

新项目接入时，由一位开发者安装用户级 `app-services-init`，初始化项目并提交生成的项目级 `app-services`。团队成员检出仓库后，即可直接用 `app-services` 管理 Spring Boot 和 Node.js 服务，无需安装初始化器，也无需 MCP。

## 能做什么

| 功能 | 在项目中的用法 |
|---|---|
| 发现与刷新 | 识别 Maven、Gradle、共享 IDEA 启动配置和 Node.js 包脚本。刷新时保留有效的服务键、已选入口、JVM 参数和生成段外的团队说明。遇到歧义或手改冲突时会提示。 |
| 列出与解析 | `list` 列出服务键，`resolve api` 查看该服务当前使用的模块、入口和参数。 |
| 只读状态 | `status api` 查单项，`status` 查清单全部服务。`running` 表示受管进程存活，业务就绪需另行确认。`not_running` 表示当前工作树中该服务没有运行中的受管实例。无法核实时返回 `unknown` 并说明原因。 |
| 启动与停止 | `start api`、`stop api` 操作单项，也可传入多个服务键。批量操作按输入顺序去重，一项失败仍处理后续项。实例按真实工作树和服务键隔离。 |
| 应用 JVM 参数 | 在项目级 `services.json` 的 `services.<id>.jvmArgs` 中填写附加参数。启动时，这些参数接在源 VM 参数之后，按顺序逐项传给实际运行服务的 Java 进程，保留重复项和参数内的空格。 |

## 安装用户级 Skill

准备 Node.js 20 或更高版本。**在包含 `app-services-init/scripts/init.mjs` 的本 Skills 仓库工作副本或解压根目录**运行下方对应系统的命令，复制整个 `app-services-init` 文件夹。按宿主选择第一行的目录值。

| 宿主 | 目录值 | 安装后的初始化入口 |
|---|---|---|
| Codex | `.agents/skills` | `~/.agents/skills/app-services-init/scripts/init.mjs` |
| Claude Code | `.claude/skills` | `~/.claude/skills/app-services-init/scripts/init.mjs` |

**Windows PowerShell**

~~~powershell
$skillsDir = '.agents/skills'  # Claude Code 改为 '.claude/skills'
$dest = Join-Path $HOME $skillsDir
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Copy-Item -LiteralPath ./app-services-init -Destination $dest -Recurse -Force
~~~

**macOS / Linux shell**

~~~sh
skillsDir='.agents/skills'  # Claude Code 改为 '.claude/skills'
mkdir -p "$HOME/$skillsDir"
cp -R ./app-services-init "$HOME/$skillsDir/"
~~~

## 接入业务项目

**切换到业务项目根目录**，在宿主中说“初始化本项目的服务管理”。以后服务有变动时，说“刷新本项目的服务清单”。也可以在同一终端沿用安装时选定的 `skillsDir`，直接运行初始化器并用 `list` 核验结果。

**Windows PowerShell**

~~~powershell
@{ projectRoot = '.'; skillDir = $skillsDir } | ConvertTo-Json -Compress | node "$HOME/$skillsDir/app-services-init/scripts/init.mjs"
$asm = "./$skillsDir/app-services/scripts/asm.mjs"
node "$asm" list
~~~

**macOS / Linux shell**

~~~sh
printf '{"projectRoot":".","skillDir":"%s"}\n' "$skillsDir" | node "$HOME/$skillsDir/app-services-init/scripts/init.mjs"
asm="./$skillsDir/app-services/scripts/asm.mjs"
node "$asm" list
~~~

重复执行同一初始化命令即可刷新。生成物位于业务仓库的 `.agents/skills/app-services/` 或 `.claude/skills/app-services/`。将整个目录随业务代码提交，团队成员检出后即可使用其中的服务清单和项目命令。

在业务项目根目录运行以下命令时，将 `api`、`web` 换成 `list` 列出的服务键。

~~~sh
node "$asm" resolve api
node "$asm" status
node "$asm" start api web
node "$asm" stop api web
~~~

启动 Node.js 服务需要项目的包管理器和依赖。启动 Java 服务需要 JDK 的 `java`、`jar` 和已构建的匹配可执行 JAR。初始化与启动均不会代为构建项目。详情见[发现与运行条件](docs/initialization-flow.md)、[清单格式与参数](docs/format-v1.md)。

## 开发与许可

在本 Skills 仓库根目录运行 `npm ci` 和 `npm test`。开发依赖仅用于仓库测试，安装和使用 Skill 可直接复制目录。项目采用 [Apache License 2.0](LICENSE)，随附的 XML 解析器 sax 使用[其自身的许可证](app-services-init/runtime/vendor/LICENSE.md)。
