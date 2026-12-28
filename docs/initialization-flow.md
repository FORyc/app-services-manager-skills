# 初始化项目服务

用户安装整个 [app-services-init](../app-services-init/SKILL.md) 一次。在业务工作树内调用它，生成仓库级 `app-services`。团队之后只需检出仓库和准备 Node.js 20+，就能列出服务和解析引用。

| 宿主 | 用户级安装目录 | 项目级技能父目录 |
|---|---|---|
| Codex | `~/.agents/skills/app-services-init` | `.agents/skills` |
| Claude Code | `~/.claude/skills/app-services-init` | `.claude/skills` |

## 服务从哪里来

- **Spring Boot**。递归查找实际存在的 Maven、Gradle 或 Gradle Kotlin DSL 模块，包括根模块。以标准 `src/main/java`、`src/main/kotlin` 下可静态识别的 Boot 应用和 main 为依据。Maven 的 `pom` 聚合模块和没有启动类的库不生成服务。构建文件仅作为项目原生入口引用，扫描期间不运行构建脚本。
- **共享 IDEA**。读取根目录 `.run/*.xml` 和 `.idea/runConfigurations/*.xml` 中的 Spring Boot 或 Application 配置，按主类归属到构建模块。重名主类尝试结合 IDEA 模块名消歧。新服务优先采用唯一匹配的共享运行配置。多个配置用回执中给出的绑定选择。个人工作区不参与扫描。
- **Node.js**。遍历工作树中的包，包含 npm、pnpm、Yarn 等 workspace 的实际子包。读取自身 `package.json` 中非空的 `dev`、`start`、`serve` 及其冒号变体，跳过常见的 workspace 批量转发命令。只有依赖或测试脚本的包不生成服务。显式选择可指定目标包中其他已存在的脚本。解析包管理器时从模块向根查找 `packageManager` 或锁文件，最后默认 npm。
- 扫描跳过隐藏子目录、嵌套 Git 仓库、依赖和常见构建产物。目录链接不递归，读取和写入涉及链接或 junction 的路径会被拒绝。显式项目根先解析成真实目录。非常规源码目录、动态生成的主类、任意构建逻辑及 workspace 编排的实际运行行为不在静态发现范围内。

## 刷新与恢复

在原工作树重复调用同一初始化器。仍有效的服务键、入口和附加参数会保留。脚本正文或共享 IDEA 源参数变化后，下一次 `resolve` 直接读取。失效的引用先返回候选，由用户通过 [bindings](format-v1.md) 确认重新绑定或移除。已有项目突然扫空时保留原清单。

项目目录内包含 `SKILL.md`、`services.json`、`scripts/asm.mjs` 及其所需模块、XML 解析器和清单 Schema。请完整共享这个目录。团队说明放在生成段标记外，刷新时保留。已存在的合法独立清单可以补齐配套文件。同名手写 Skill、手改生成段或已修改的执行文件会得到具体冲突提示。可先备份冲突文件，再按提示恢复或移走并重试。

同一目标的写入通过技能父目录下的 `.app-services-init.lock` 串行化，竞争者可重试。写入前复查项目，首次生成通过同目录暂存后重命名发布，刷新仅替换变化的文件，写入异常时恢复已经替换的原件。进程被强制终止时，先确认没有初始化器在运行，检查同目录 `.app-services-stage-*` 的暂存文件与备份，再移除遗留锁并重试。

## 项目入口边界

`list` 核验清单引用并列出服务键、类型、模块目录。`resolve <服务键>` 输出该服务当前的入口、主类与 JVM 参数，或包管理器与脚本正文。这两个命令都只读工作树。项目安装依赖、构建、前台或后台启停、进程状态、就绪探测和日志管理均不属于本版入口。
