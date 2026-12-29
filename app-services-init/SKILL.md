---
name: app-services-init
description: 首次接入或刷新 Spring Boot 和 Node.js 项目的服务清单。接入或刷新时可按服务名或项目相对目录补录，并按请求调用项目入口编译。
---

# 初始化或刷新本项目

本 Skill 负责首次接入和刷新。已接入项目的日常补录和“编译 worker”优先交给项目级 `app-services`。接入或刷新时收到“把 apps/worker 加进来并编译”，先按服务名查已有清单的键，或按项目相对目录查 `modulePath`。唯一命中就沿用实际服务键和原配置，直接按请求编译。

项目级 Skill 以随附的[项目模板](templates/app-services.md)为准。调用下方初始化脚本渲染，保留模板正文和顺序。模型只根据实际入口提供请求参数，有歧义时请用户选择。

新项目走下方初始化流程。Java 模块的基础键优先取基础配置中明确的 Spring 应用名，其次取 Maven artifactId，再取模块目录名。同一模块的不同名共享 IDEA 配置分别登记，同名按共享目录、文件和 XML 顺序取首条。首条占用基础键，其余按配置名取键。Node.js 优先取包名，缺失时取模块目录名。补录时先读目标包的脚本正文，或模块的 Spring Boot 启动类和共享 IDEA 配置。启动入口明确时，替用户把选定项放进 `bindings`，包括用户点名且实际存在的非常规脚本。`build`、`test`、`lint` 等维护脚本不能仅因是唯一脚本就当作启动入口。有多个合理候选、缺少必要信息或存在冲突时，简短列出待确认项，等确定后再补录。

初始化 Node.js 服务时，一个启动候选可直接作为默认值。多个候选且用户尚未指定时，用中文列出该模块的真实脚本键，问“以后直接启动这个服务时，用哪个脚本？”。用户已指明或答复后把选择写进原请求的 `bindings` 再调用。只展示键，不展示脚本正文。刷新沿用有效的 `entry.script`。日常查看或更改默认值、临时选择模式交给项目级 Skill。

补录成功后用项目入口 `resolve 实际服务键` 核验。用户要求编译时只执行 `build 实际服务键`。Maven 构建前仍须确认 IDE 或外部启动的本项目 Java 服务已停止，脚本会检查清单中的受管 Java 服务。

1. 调用本 Skill 自带的 [scripts/init.mjs](scripts/init.mjs)，使用 Node.js 20+。在用户的工作目录通过标准输入传一份 JSON 对象。Git 工作树默认请求为 `{}`。非 Git 目录传 `{"projectRoot":"."}`。项目和宿主目录已明确时直接生成。
2. `skillDir` 指相对项目根的技能父目录。Codex 使用 `.agents/skills`，Claude Code 使用 `.claude/skills`。从两者之一的用户目录安装时会自动识别宿主。独立调用可设置 `ASM_HOST=codex` 或 `claude`。使用自定义发现路径时，先由宿主把确实已配置的相对路径通过环境变量 `ASM_SKILL_DIRS` 传成 JSON 字符串数组，然后在请求中选择其中一个。
3. 读取 [v1 请求与回执](references/init.schema.json)。`created`、`updated`、`unchanged` 返回清单位置、服务键和实际差异。`needs_input` 时向用户展示候选或冲突。将用户确认的 `bindings` 合并进原请求重试。对失效且已消失的服务可确认 `{"bindings":{"旧服务键":null}}`。同名手写说明须由用户先移走或更名。`no_services` 和 `error` 时展示诊断。
4. 生成的 [v1 服务清单](references/services.schema.json)按[混合项目示例](references/services.example.json)记录引用。Java 的 `jvmArgs` 每项是一个附加 JVM 参数，允许重复与内嵌空格。共享 IDEA 的源 VM 参数保留在原 XML 中。团队应只把适于共享的附加值写入清单。
5. 在项目根用生成的 `node <skillDir>/app-services/scripts/asm.mjs list` 或 `resolve 服务键` 核验当前服务。输出的源参数和脚本正文供本机查看。日常启停使用同一项目脚本的 `start 服务键 [其他服务键...]` 和 `stop 服务键 [其他服务键...]`。只读查询用 `status` 查看清单所有服务，或用 `status 服务键` 单查。遇到 `unknown` 时应报告原因并保留该项。初始化及刷新本身只读项目配置和写入 Skill。刷新会升级原版生成脚本。手改脚本先提示冲突。

在采用 Codex 默认目录的项目根，可直接运行：

~~~powershell
$init = Join-Path $HOME '.agents/skills/app-services-init/scripts/init.mjs'
'{"projectRoot":".","skillDir":".agents/skills"}' | node $init
~~~

若 `apps/web` 提供多个启动脚本，用户选定 `dev:local` 后可重试：

~~~powershell
'{"projectRoot":".","bindings":{"web":{"type":"node","modulePath":"apps/web","entry":{"kind":"package-script","script":"dev:local"}}}}' | node $init
~~~
