# ASM Skills

把 [app-services-init](app-services-init/SKILL.md) 整个目录复制到宿主的用户技能目录，即可在任意项目里初始化服务清单。需要 Node.js 20 或更高版本。发行目录自带 XML 解析器 sax 1.4.3 及其[许可证](app-services-init/runtime/vendor/LICENSE.md)。初始化器和生成物都可以离线运行。

## 在项目里使用

以下 PowerShell 命令从目标项目根运行，假设用户级 Skill 装在 Codex 默认目录。标准输入传 JSON，避免 shell 更改引号。

~~~powershell
$init = Join-Path $HOME '.agents/skills/app-services-init/scripts/init.mjs'
'{"projectRoot":".","skillDir":".agents/skills"}' | node $init
node .agents/skills/app-services/scripts/asm.mjs list
node .agents/skills/app-services/scripts/asm.mjs resolve api
~~~

`resolve` 的参数是 `list` 返回的服务键。将生成的整个项目级 `app-services` 目录随项目提交，换工作树后可直接使用。Claude Code 的用户目录和项目目录均使用 `.claude/skills`。

[初始化流程](docs/initialization-flow.md)说明扫描范围、冲突处理和运行边界。[v1 格式](docs/format-v1.md)给出请求、选择、回执与 JVM 参数约定。

## 开发校验

在本仓根目录运行。开发依赖用于格式回归，业务项目无需安装。

~~~sh
npm ci
npm test
~~~

[格式测试](test/format.test.mjs)使用 Ajv Draft 2020-12 校验两份 Schema，并检查元数据、编码及文档链接。[入口测试](test/init.test.mjs)在临时工作树运行真实初始化器和生成的服务解析命令。
