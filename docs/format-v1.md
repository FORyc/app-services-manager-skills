# 初始化请求与项目清单 v1

[初始化器](../app-services-init/scripts/init.mjs)接受单个 JSON 参数，也可以从标准输入读取。空输入等同于 `{}`。标准输出只有一份 JSON 回执，`error` 的退出码为 1。其他状态退出码为 0，调用者应检查 `status`。

| 请求字段 | 含义 |
|---|---|
| `projectRoot` | 可选。默认当前 Git 工作树根。显式路径可以是绝对路径或相对调用目录的路径，也适用于非 Git 项目。 |
| `skillDir` | 可选，使用项目相对路径。显式值必须在当前宿主可发现目录内。默认优先沿用已有管理 Skill，其次已有技能父目录。多个等价目录需要选择。无既有约定时使用宿主默认目录，独立调用未指定宿主时默认 Codex。 |
| `bindings` | 可选。对象的键为服务 ID，值含 `type`、`modulePath`、`entry`，格式同清单中的引用。可一次确认多项。值为 `null` 表示确认移除已失效的服务。每次请求都会重新核验引用。 |

例如从项目根使用下列 PowerShell 命令选择一个共享 IDEA 入口。文件和配置名应使用实际回执中的值。

~~~powershell
$init = Join-Path $HOME '.agents/skills/app-services-init/scripts/init.mjs'
'{"projectRoot":".","bindings":{"api":{"type":"spring-boot","modulePath":"apps/api","entry":{"kind":"idea-run","file":".run/Api.run.xml","name":"Api Dev"}}}}' | node $init
~~~

## 六种回执

| 状态 | 含义 |
|---|---|
| `created` | 首次生成。返回相对路径 `manifest`、完整的 `serviceIds`，以及 `changes`。其中 `added` 等于完整列表。 |
| `updated` | 更新文件。按服务键比较已有和新的清单，`added` 为新增，`changed` 为同键内容变化，`removed` 为移除。仅修复配套文件时三个列表可为空。 |
| `unchanged` | 有效输入和生成文件无变化，三个差异列表为空。保留文件及时间戳。 |
| `needs_input` | 存在歧义、失效引用、手写 Skill 冲突、目录需要选择或已有项目扫空。 |
| `no_services` | 新项目未发现可管理服务。 |
| `error` | 无效配置、清单、版本或读写失败。 |

后三种返回 `status` 和非空 `messages`，不发布生成物。成功回执中的列表与新生成的清单键按 UTF-16 码元升序排列，JSON 为 UTF-8 无 BOM、两空格缩进、LF、末尾换行。已经合法且语义相同的用户清单保留原文。Windows 检出仅把 LF 转为 CRLF 时视为无变化，管理说明、运行时和清单均保留原字节及时间戳。

## 服务清单

[混合项目示例](../app-services-init/references/services.example.json)含有完整 Java 和 Node.js 服务。清单顶层为数字 `schemaVersion: 1` 和非空 `services` 对象。服务键区分大小写，可使用 `@team/web`，首尾不能有空白。每项必填 `type`、`modulePath` 和 `entry`。模块目录相对工作树根，根模块使用 `.`。相对路径统一使用 `/`，禁止盘符、反斜线、空段及点段。请求和清单拒绝未知字段、重复 JSON 键。解析入口同时检查磁盘上的模块和引用。

| 类型 | 入口 | 引用字段 |
|---|---|---|
| `spring-boot` | `boot-module` | 模块内的 `buildFile` 取 `pom.xml`、`build.gradle` 或 `build.gradle.kts`。可用 `mainClass` 固定启动类，省略时须能确定唯一主类。 |
| `spring-boot` | `idea-run` | `file` 为项目相对路径，`name` 精确指定共享 XML 内的配置名。 |
| `node` | `package-script` | `script` 为目标包中非空启动脚本的实际键。 |

### 应用 JVM 参数

两种 Java 入口共用服务级 `jvmArgs`。新服务默认 `[]`，已有 v1 清单允许省略，解析时按空数组处理。刷新保留已有数组。每个字符串代表一个完整参数，顺序、重复、引号和内嵌空格原样保留。例如 `["-Dlabel=local api","-ea","-ea"]` 含三个参数。Node.js 服务出现该字段即为无效清单。

项目源设置在前，清单附加项在后。`start` 生成 `java <源 VM 参数> <清单附加项> -jar <匹配产物> <程序参数>` 的参数数组。`--add-opens`、`--add-exports` 等双元素选项可以把独立值放在数组下一项。显式选择应用入口的 `-jar`、`-m`、`--module` 及游离的主类名会被拒绝。

共享 IDEA 的 `VM_PARAMETERS` 按空白分词，支持单双引号分组与转义引号。支持 `ACTIVE_PROFILES`、`PROGRAM_PARAMETERS`、`WORKING_DIRECTORY` 和 `envs`，工作目录必须位于真实工作树内。启动时展开 `$PROJECT_DIR$`、`$MODULE_DIR$`，继承当前进程环境并叠加共享环境。IDEA 命名 SDK 由当前 `JAVA_HOME` 或 PATH 提供 JDK。启用的替代 JDK 目录支持本机绝对路径及上述两个目录宏。启动器用该目录的 `bin/jar` 检查产物，用 `bin/java` 启动该入口。缺少工具或路径无法识别时返回错误。IDEA 插件、启动前任务、个人环境文件和调试器不在执行范围内。

构建模块读取本模块 Maven Boot 插件 `configuration/jvmArguments` 或属性 `spring-boot.run.jvmArguments`，以及常见 Gradle `bootRun` 块内的字面量 `jvmArgs`。使用 JAR 启动时，构建文件本身不会运行。父 POM、Profile、外部 Gradle 脚本和动态配置不能作为静态参数来源；这些设置可明确写入清单或选定共享 IDEA 入口。选定 IDEA 时采用该配置自己的 VM 参数。初始化不把源环境值或命令复制进共享清单。`resolve` 的参数和脚本输出供本机查看。

[初始化 Schema](../app-services-init/references/init.schema.json) 的 `#/$defs/request`、`#/$defs/result` 定义输入输出。[服务清单 Schema](../app-services-init/references/services.schema.json)定义持久格式。[初始化流程](initialization-flow.md)列有发现范围和故障恢复方式。

Node 服务的 `entry.script` 是唯一的默认启动脚本。查询 `mode` 返回服务键、`defaultScript`、`defaultValid` 和 `availableScripts`。候选包含该包原生发现的启动脚本和仍有效的默认脚本。用户也可以明确指定其他非空包脚本。失效默认可用 `mode 服务键 新脚本` 修复；以后不带选项的 `start` 沿用它。一次性 `--mode` 不写清单。两种设置都不切换正在运行的实例。

## 手工补录服务

例如 `apps/worker/package.json` 已有 `queue:run` 脚本。将下面的 `worker` 项合并到项目级 `services.json` 现有的 `services` 对象中，保留其他服务。

~~~json
{
  "schemaVersion": 1,
  "services": {
    "worker": {
      "type": "node",
      "modulePath": "apps/worker",
      "entry": { "kind": "package-script", "script": "queue:run" }
    }
  }
}
~~~

首次还没有清单时，可让宿主把下面的请求交给初始化器。运行项目入口的 `list` 和 `resolve worker` 即可核对，刷新会保留仍有效的手工入口。

~~~json
{"projectRoot":".","bindings":{"worker":{"type":"node","modulePath":"apps/worker","entry":{"kind":"package-script","script":"queue:run"}}}}
~~~

Spring Boot 项使用 `"type":"spring-boot"` 和实际模块的 `modulePath`。模块入口可写为 `{"kind":"boot-module","buildFile":"pom.xml","mainClass":"demo.Worker"}`，Gradle 对应 `build.gradle` 或 `build.gradle.kts`。共享 IDEA 入口可写为 `{"kind":"idea-run","file":".run/worker.xml","name":"Worker"}`。模块和启动类仍须能从项目静态解析，清单只引用已有入口。
