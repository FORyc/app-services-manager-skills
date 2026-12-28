---
name: app-services-init
description: 在用户要求接入仓库或刷新服务清单时，按 Spring Boot 和 Node.js 项目配置初始化或更新项目级 app-services Skill。
---

# 初始化或刷新本项目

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
