# ASM Skills

把 [app-services-init](app-services-init/SKILL.md) 整个目录复制到宿主的用户技能目录，即可在任意项目里初始化服务清单。需要 Node.js 20 或更高版本。发行目录自带 XML 解析器 sax 1.4.3 及其[许可证](app-services-init/runtime/vendor/LICENSE.md)。初始化器和生成物均可离线使用。列出和解析服务只需要 Node.js，实际启动需要对应的项目工具链。

## 在项目里使用

以下 PowerShell 命令从目标项目根运行，假设用户级 Skill 装在 Codex 默认目录。标准输入传 JSON，避免 shell 更改引号。

~~~powershell
$init = Join-Path $HOME '.agents/skills/app-services-init/scripts/init.mjs'
'{"projectRoot":".","skillDir":".agents/skills"}' | node $init
node .agents/skills/app-services/scripts/asm.mjs list
node .agents/skills/app-services/scripts/asm.mjs resolve api
node .agents/skills/app-services/scripts/asm.mjs status
node .agents/skills/app-services/scripts/asm.mjs status api
node .agents/skills/app-services/scripts/asm.mjs start api web
node .agents/skills/app-services/scripts/asm.mjs stop api web
~~~

`resolve`、`start`、`stop` 的参数都是 `list` 返回的服务键。将生成的整个项目级 `app-services` 目录随项目提交，换工作树后可直接使用。Claude Code 的用户目录和项目目录均使用 `.claude/skills`。

[初始化流程](docs/initialization-flow.md)说明扫描范围、冲突处理和运行边界。[v1 格式](docs/format-v1.md)给出请求、选择、回执与 JVM 参数约定。

## 当前功能

用户级 Skill 发现、初始化和刷新服务，升级已有项目入口，并在歧义或冲突时返回候选。项目级 Skill 支持 `list`、`resolve`、`status`、`start` 和 `stop`。Node.js 使用模块脚本和包管理器。Java 使用已构建的匹配 JAR，将附加 JVM 参数逐项传给应用。

`status` 按清单顺序（服务键升序）返回全部受管状态，`status api` 单查工作树中的实例。`running` 只确认存活，`not_running` 是正常结果，`unknown` 附原因并令命令退出码为 1。批量启停按输入顺序去重，某项失败仍处理其余项，返回完整数组。

Windows 使用系统作业对象。Linux/macOS 使用独立进程组和本机 Unix 套接字。`started` 仅确认启动进程经过 1.5 秒观察期。停止会先请求正常退出，再清理受管进程树。

## 开发校验

在本仓根目录运行。开发依赖用于格式回归，业务项目无需安装。

~~~sh
npm ci
npm test
~~~

[格式测试](test/format.test.mjs)使用 Ajv Draft 2020-12 校验两份 Schema，并检查元数据、编码及文档链接。[入口测试](test/init.test.mjs)在临时工作树运行真实初始化器和生成的服务解析命令。

[真实启停回归](test/lifecycle.test.mjs)通过生成的 CLI 启停临时 npm 和 Java 应用。可单独运行 `node --test test/lifecycle.test.mjs`。Java 用例使用 `JAVA_HOME` 或 PATH 中的 `java`、`javac` 和 `jar`。迁移用例从本地 Git 历史读取 `ba7934a`。
