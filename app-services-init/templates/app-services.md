---
name: app-services
description: 列出、补录、构建、启停或查询本项目的 Spring Boot 和 Node.js 服务，查看或更改运行工具路径及 Node 启动模式。
---

# 本项目服务

在真实项目工作树内读本 Skill 同目录的 `services.json`。按用户请求调用宿主已有的文件、终端和任务能力。构建和启动直接使用业务项目的工具。项目级 Skill 可独立使用。

可先说“用 app-services 列出本项目的服务”，再用返回的实际服务键指定目标，例如“查询 api 的状态”。

## 按请求操作

- **列出和查询**。列出实际服务键、类型、模块，核验入口。按实际键或项目相对目录定位。命中多个服务时列出键和入口供选择。“查看 api 的运行环境和启动参数”只读核验有效路径、来源（服务覆盖、项目默认或原生发现）、版本及下次启动参数，说明适用性和待解决项，隐藏敏感值。
- **核实运行中的实例**。仅在用户明确要求时，先通过宿主已确认归属的任务定位实际子进程及可用启动信息。确认归属和权限后，Java 可在本机用同一 JDK 的 `jcmd <pid> VM.command_line` 定向查询该 JVM，Node 则核对实际执行脚本的子进程，npm 启动器的信息不能作为业务进程的证据。区分原始启动记录与当前可证实的参数，原始输出只在本机筛选脱敏后展示。证据不足时说明未知，禁止枚举整机命令行或环境。初始化从项目配置推导参数，不为此启动服务或探测进程。
- **补录**。“把 apps/worker 加进来并编译”或“编译 worker”先查已有条目。缺少条目时，只读核验目标入口和所需工具。只增加目标条目，明确要求补录时可保存必要的工具覆盖。重读核验后再按请求构建。核验失败时只撤回自己刚写且未被改动的项，构建失败时保留有效绑定。
- **调整工具路径**。“把项目默认运行 JDK 设为……”只改 `runtimeDefaults.java`。“只让 legacy 用 JDK 8”只改该服务的 `runtime.java`。“让 legacy 的运行 JDK 恢复项目默认”删除该字段。写前按“安全写入”核验，当前实例保持原配置。只读查询、普通构建和启动不保存解析结果，状态和停止不探测工具。
- **构建、启动和停止**。至少指定一个目标。批量按首次出现顺序去重，逐项执行并报告，失败后继续，保留已经成功的操作。单项给单个结果，批量给逐项结果。构建成功记为 `built`，操作失败附原因并报告本批有失败。单独启动使用已有产物，单独构建结束后直接报告结果。
- **Node 启动模式**。从当前包列出默认脚本、它是否有效和可选键。候选包含可自动发现的启动脚本和仍有效的默认脚本。用户也可明确选择包内其他非空脚本。更新默认值只修改 `entry.script`，可修复失效默认值。“这次用 start 启动 @team/web”仅覆盖本次，可在默认值失效时用于启动。批量的一次性模式逐项核验，Java 项报告不适用。已运行的实例保持原模式，切换运行实例需先停止再启动。

## 发现与登记

初次发现和补录只读项目配置。跳过旧 MCP YAML、个人配置、隐藏目录、嵌套 Git 仓库、依赖、产物和库模块。共享 IDEA 目录按下述规则单独读取。扫描不跟随链接或 junction。路径涉及链接、越界或归属不明时先确认。

- **Java 和 Kotlin**。读取实际模块的 `pom.xml`、`build.gradle` 或 `build.gradle.kts` 和标准 `src/main/java`、`src/main/kotlin`。需要可静态识别的 Boot 应用及 JVM 主类。Kotlin 顶层 main 的类名考虑文件的 `@file:JvmName`。跳过 Maven `pom` 聚合模块和无启动类的库。无共享配置且有多个主类或构建文件时，请用户选定入口。
- **Spring 基础名**。新 Java 服务优先用明确的 `spring.application.name`，其次用 Maven `artifactId` 或模块目录名。依次读取模块的 `src/main/resources` 和 `config`，每处先 `bootstrap` 后 `application`，同前缀按 properties、yaml、yml 顺序覆盖。忽略环境后缀文件、按 profile 或云平台激活的文档。动态名称回退到模块标识。
- **共享 IDEA**。先扫根目录 `.run/*.xml`，再扫 `.idea/runConfigurations/*.xml`。各目录按文件名排序，文件内按 XML 顺序。Spring Boot 或 Application 配置优先读 `SPRING_BOOT_MAIN_CLASS`，缺失时读 `MAIN_CLASS_NAME`，按主类归属到实际 Boot 模块。两字段冲突或主类重名时结合配置类型和 IDEA 模块名核对。跳过 default 和 temporary，同名按上述顺序取首条。首个共享入口占该模块基础键，其余各用配置名登记。归属仍不明时列候选。已有 `idea-run` 按原 `file` 和 `name` 核验，保留有效引用。
- **Node.js**。读实际包（含 workspace 子包）的 `package.json`，以包名为基础键，缺失时用目录名。自动候选是非空的 `dev`、`start`、`serve` 及其冒号变体，跳过 workspace 批量转发。只有维护脚本的包不自动登记。唯一候选可直接采用，有多个且用户未指定时只列实际脚本键，请用户选默认模式。主动指定的脚本须在目标包中存在且非空，启动脚本名不能以短横线开头。

已有有效键和选择优先保留，刷新只补缺少的变体。先给新模块分配基础键，再分配额外的共享配置键。新键冲突时附 `@模块路径`，仍冲突时从 `-2` 起加序号。用户已选的键和本轮待确认的键都先占位。缺少确定入口时列明待确认项再写入。

## 清单 v1

`schemaVersion` 是数字 `1`，`services` 是以实际服务键索引的非空对象。服务键区分大小写，可用 `@team/web`。服务键、配置名和脚本名非空，首尾无空白且无控制字符。每条必有 `type`、`modulePath` 和 `entry`。项目相对路径统一用 `/`，根模块写 `.`，其他路径禁止盘符、反斜线、控制字符、空段和点段，且必须在真实工作树内。核验重复 JSON 键、未知字段和实际引用。

| `type` | `entry.kind` | 入口字段 |
| --- | --- | --- |
| `spring-boot` | `boot-module` | `buildFile` 是模块内的 `pom.xml`、`build.gradle` 或 `build.gradle.kts`。省略 `mainClass` 时须能唯一确定 JVM 主类。 |
| `spring-boot` | `idea-run` | `file` 是项目相对的共享 XML 路径，`name` 是文件内的准确配置名。 |
| `node` | `package-script` | `script` 是目标包中实际非空脚本的键，也是唯一的持久默认值。 |

Java 服务可有 `jvmArgs` 字符串数组，新项默认 `[]`，已有清单省略时按空数组使用。保留数组顺序、重复项、引号和内嵌空格。Node 项没有该字段。源 VM 和应用参数、环境值、实例凭据和脚本正文留在原处。

可选的顶层 `runtimeDefaults` 保存项目工具路径，每个服务可用可选的 `runtime` 逐字段覆盖。两者都是扁平映射，值是单个可执行文件或包装器的路径字符串。Java 键为 `java`（运行 JDK 的 `bin/java[.exe]`，从同一 JDK 找 `jar`）、`buildJava`（构建启动 JDK 的 `bin/java[.exe]`）、`maven`、`gradle`。Node 键为 `node` 及实际包管理器的 `npm`、`pnpm`、`yarn` 或 `bun`，管理器也可用下文规定的官方 CLI JS 入口。

缺省字段才继承，清除覆盖时删除该字段。路径映射不接受 `null` 或空字符串。两层映射均可省略，工具未定位时保留服务并报告。旧 v1 清单中的 `runtime` 保留为服务覆盖。入口、`jvmArgs`、IDEA 环境和参数、Node 默认或临时脚本模式仍按服务处理。

- 优先保存经核验的项目内构建 Wrapper 路径，相对于工作树，用 `/`，如 POSIX 的 `mvnw`、`gradlew`，或 Windows 的 `mvnw.cmd`、`gradlew.bat`。相对路径不用于搜索 PATH，目标必须在工作树内。
- 其次可用已验证的环境目录引用，开头仅允许一个 `${变量名}/`，后接目录内的文件路径。允许的变量是 `JAVA_HOME`、`MAVEN_HOME`、`GRADLE_HOME`、`NVM_SYMLINK`、`NVM_BIN`、`PNPM_HOME`。只取对应变量，须为绝对目录，按文件路径解析后核验目标、工具身份与版本。
- 也可保存已核验且适合共享的绝对文件路径。个人目录或其他本机专用路径优先用可移植引用，无法表示时先问用户是否保存。禁止向清单写入秘密。路径内空格按原样保留，不外加引号。字段不接受目录、版本号、裸 PATH 工具名、参数或 shell 表达式。除规定的目录引用外不展开变量、`~` 或通配符，不允许路径穿越。

```json
{
  "schemaVersion": 1,
  "runtimeDefaults": {
    "java": "${JAVA_HOME}/bin/java.exe",
    "buildJava": "${JAVA_HOME}/bin/java.exe",
    "maven": "mvnw.cmd",
    "node": "${NVM_SYMLINK}/node.exe",
    "pnpm": "${NVM_SYMLINK}/pnpm.cmd"
  },
  "services": {
    "api": {
      "type": "spring-boot",
      "modulePath": "apps/api",
      "entry": { "kind": "boot-module", "buildFile": "pom.xml", "mainClass": "demo.Api" },
      "jvmArgs": ["-Dlabel=local api", "-ea", "-ea"]
    },
    "legacy": {
      "type": "spring-boot",
      "modulePath": "apps/legacy",
      "entry": { "kind": "idea-run", "file": ".run/legacy.run.xml", "name": "Legacy" },
      "runtime": { "java": "D:/Team SDKs/Java 8/bin/java.exe" }
    },
    "@team/web": {
      "type": "node",
      "modulePath": "apps/web",
      "entry": { "kind": "package-script", "script": "dev:local" }
    },
    "worker": {
      "type": "node",
      "modulePath": "tools/worker",
      "entry": { "kind": "package-script", "script": "start" },
      "runtime": {
        "node": "D:/Team SDKs/Node 20/node.exe",
        "npm": "D:/Team SDKs/Node 20/npm.cmd"
      }
    }
  }
}
```

示例中 `JAVA_HOME` 指向 JDK 17，根目录的 `mvnw.cmd` 属于两个 Java 服务的 reactor。legacy 用 JDK 8 启动，仍继承 JDK 17 构建。web 的 workspace 使用共同的 Node 和 pnpm。独立的 worker 声明 npm 并使用自己的 Node。

### 安全写入

保留已有服务键、有效的手选入口、完整 `jvmArgs` 和团队说明。发现失效引用时请用户确认重绑或移除。已有项目扫空、清单无效、同名手写说明、已知用户删除或手工维护的数据须先保护，刷新不自动恢复已知删除项。可用工作树差异或现有项目说明辨认用户改动。无法判断归属时先确认。

首次接入只按项目明确的默认、根声明、共同 Wrapper 或同一适用范围内无歧义的共同证据给出默认。扫描顺序和多数结果不构成证据。仅保存已核验、适合共享的字段，局部差异写覆盖。证据冲突时记录可核实的例外或请用户确认项目默认。

全量刷新可为范围内新增服务和原来继承或缺工具的已有服务，补入有明确原生证据且通过核验的必要路径。旧 v1 省略 `runtime` 的服务也可在工具定位后补齐。定向补录只改目标。刷新和补录保留项目默认、显式覆盖及仍有效的继承，显式绑定与新约束冲突时请用户处理。旧项目首次写入 `runtimeDefaults` 时，由初始化 Skill 先核验并升级项目说明，与清单一起发布。

修改默认前，按服务与动作预演所有实际继承者的有效工具和入口，核验硬约束及连带影响，例如未设置 `buildJava` 时的 JDK 回退、Node 与包管理器的兼容性。只写用户指定的默认字段。保留显式绑定，即使写法恰好与默认相同。删除服务覆盖前也要核验恢复继承后的结果。

“把共同环境收为项目默认”须先列出归并前后的有效工具、入口和受影响服务。确认原行为不变后，写入共有字段，只移除可证实能归并或用户明确同意移除的同字段重复绑定。保留例外、已知固定值和语义不同的绑定。绝对路径和环境目录引用即使当前指向同一文件，仍各自保留。

写前重读，保留其他修改。无语义变化时保留原字节和时间戳，LF 与 CRLF 等价。新增清单用 UTF-8 无 BOM、两空格缩进、LF 和末尾换行，新清单服务键按 UTF-16 码元升序。使用宿主的条件写入或独占写入能力，有冲突则重读核验后再写。首次发布可在目标同级暂存并在核验后发布完整目录。写入或核验失败时保留原件，只撤回可确认属于本次且未被更改的修改。

## 参数来源

- **共享 IDEA**。核对主类与模块后，先读 `ALTERNATIVE_JRE_PATH_ENABLED`，再解释 `ALTERNATIVE_JRE_PATH`。明确为 `false` 或 `0` 时忽略替代设置，启用时按路径或命名 SDK 解析。标记缺省时，有效的显式目录按既有共享配置处理，不能判断是否启用时说明待确认。路径可用 `$PROJECT_DIR$`、`$MODULE_DIR$`，核对真实 JDK。命名 SDK 是名称，须核对宿主已知的 SDK 映射或请用户指定兼容 JDK。再读 `WORKING_DIRECTORY`、`VM_PARAMETERS`、`PROGRAM_PARAMETERS`、`ACTIVE_PROFILES` 和 `envs`。按源格式解析引号分组、转义和上述目录宏。工作目录默认模块目录，必须存在于真实工作树内。活动 profile 作为源 JVM 选项置于源 VM 参数前，运行子进程继承环境并叠加共享环境。IDEA 插件、个人配置和启动前任务不参与。
- **构建模块**。`boot-module` 的源 VM 参数取模块内 Maven Boot 插件的 `configuration/jvmArguments` 或 `spring-boot.run.jvmArguments`，或 Gradle `bootRun` 的字面量 `jvmArgs`。无法静态确定的动态参数只报告来源和待确认项。应用启动参数须有已选入口的配置或用户明确提供。工作目录默认模块目录。
- **构建 JVM 与环境注入**。检查所属构建中的 `.mvn/jvm.config`、`gradle.properties`（如 `org.gradle.jvmargs`、`org.gradle.java.home`）等相关设置。将其作为构建参数来源，不追加到业务 `java -jar`。对已知会影响本次工具或服务的 `JAVA_TOOL_OPTIONS`、`JDK_JAVA_OPTIONS`、`NODE_OPTIONS` 只按需确认存在性和可能影响，不枚举全机变量或展示值。
- **Node 包**。从目标 `package.json` 查脚本实际键和正文，按清单默认或本次覆盖选择。工作目录是该包目录。展示必要的参数来源和环境变量名，隐去值。脚本动态行为只能在获得相应执行授权后核实。

## 定位运行工具

1. **确定动作所需工具与约束。** Java 启动核对共享 IDEA 指定 JDK、项目声明及 JAR 兼容性，支持 Java 8。构建按实际入口确定 Maven 或 Gradle，再查构建启动 JDK、项目 toolchain 和编译目标。编译目标不能据以指定精确 JDK。Node 先核实目标包是否确属该 workspace，以及锁文件和版本声明的来源，在所属范围内逐级查 `.nvmrc`、`.node-version`、`engines.node`、`packageManager` 和锁文件。每级优先管理器声明，均无时用 npm。同一 workspace 的声明冲突须说明并消歧，默认路径不能替代这个判断。独立包按自身要求。确定管理器后核验声明版本，只取同名字段及所需的 `node`，Bun 原生运行且入口不依赖 Node 时无需核验 Node。
2. **逐字段解析。** 所需字段依次取服务覆盖、项目默认、按原生证据发现的路径。`buildJava` 缺省时按下文“构建 JDK”处理。只核验实际需要的字段，无关工具即使缺失或不可用也不阻塞。核验共享 IDEA 指定 JDK、项目版本和 Wrapper 归属等硬约束。项目默认与约束冲突时，只能采用符合明确原生证据且已核实的服务例外并说明。显式服务绑定冲突、版本不兼容或无法验证时请用户处理，避免静默改选。仅在授权写入时才保存例外。
3. **核验候选。** 优先查已明确的项目环境或 Wrapper。各层绑定的 Wrapper 都须属于目标 Maven reactor 或 Gradle 构建根，发现时只沿模块到所属构建根查找。再查相关目录变量和 PATH。Windows 可运行 `Get-Command -Name java,mvn -All -CommandType Application`，POSIX 可运行 `command -v java` 和 `type -a java`。核对文件、权限、来源及版本管理器链接的当前真实目标。首个 PATH 命中只是候选。
4. **只读核验版本。** 读 JDK 根的 `release`、对应 Wrapper 的 `.mvn/wrapper/maven-wrapper.properties` 或 `gradle/wrapper/gradle-wrapper.properties` 中的发行版配置，以及 Windows 可执行文件的版本信息。必要时在确认无副作用后对可信本机可执行文件用 `java -version` 或 `node --version`。如果环境注入可能触发额外行为或回显敏感值，使用安装元数据。初始化不运行项目 Wrapper、Gradle 任务、包脚本或来源不明的二进制，不下载工具或切换全局版本。报告版本来源、未核验版本和未定位项。本机检测到的版本仅供本次核验。
5. **换机重新核对。** 可临时采用同一来源的匹配平台文件，例如同个 Wrapper 配置对应的 `mvnw` 与 `mvnw.cmd`，或者同一 `JAVA_HOME` 引用对应的 `bin/java` 与 `bin/java.exe`。验证来源、兼容性和真实文件后使用，普通刷新保留原共享绑定。若要换工具、原路径失效或候选有歧义，说明情况并请用户选择。

## 原生构建与运行

只核验本次动作所需的工具，缺构建工具时仍可启动已有匹配 JAR、查询状态或停止实例。将已选可执行文件、参数数组、工作目录和环境分别传给宿主。先以本次宿主原始环境解析路径引用，再为目标子进程设置 `JAVA_HOME`、`PATH`，避免服务的运行 JDK 改写继承的构建 JDK 引用。各数组元素保留完整参数。Windows 包装器要核验转义，无法可靠传参时报告原因。

- **构建 JDK**。Maven 和 Gradle 都先取服务的 `buildJava`，再取项目的 `buildJava`，两处均缺省时才复用兼容的有效 `java` 或独立发现构建 JDK。服务只覆盖 `java` 时，项目已设的 `buildJava` 仍生效。检查包装器、构建工具和工具链配置实际会采用哪个 JDK。
- **Maven 构建**。先确认当前项目全部 Java 服务均已停止，包含受管实例、IDE 和外部启动的服务。仍在运行或无法核实时只做静态检查，说明原因并提醒用户手动重启受影响的服务。用选定的 Wrapper 或安装版。独立模块在自身目录执行 `package`。通过 POM 的 `modules` 找所属 reactor，从其根用 `-pl` 选择目标并加 `-am`。
- **Gradle 构建**。使用选定的 Wrapper 或安装版和兼容的构建 JDK。从所属构建根按实际构建文件选择完整的 `bootJar` 任务路径，核对 `settings.gradle[.kts]` 中的模块声明和 `projectDir` 映射。映射无法静态确定时，可在构建获授权后用 Gradle 的项目查询核实。共享 IDEA 模块的构建文件不能唯一确定时，请用户确认所用构建入口。
- **Node 构建和启动**。在包目录使用有效的包管理器，项目依赖须已就绪。构建参数是 `run` 和 `build`，启动参数是 `run` 和核验后的脚本键。使用 Node 时，核对管理器和脚本分别会用哪个 Node。Windows 的 `npm.cmd`、`pnpm.cmd` 可能优先调用同目录的 `node.exe`，仅调整 PATH 无法保证一致。已验证属于兼容安装的官方 CLI JS（如 `npm/bin/npm-cli.js`）可作为管理器字段路径。用解析出的 `node` 作可执行文件，CLI 路径作第一个参数，再传 `run` 和脚本键，目标子进程 PATH 优先使用同一 Node 目录。禁止猜测入口或使用任意项目 JS。无法核实兼容或子包要求不同版本时，请用户确认已核验的匹配入口或服务覆盖。

### Java 启动

1. 按上文核实主类、运行 JDK、参数来源、目录与子进程环境。用同一 JDK 的 `jar` 检查目标模块的 Maven `target` 或 Gradle `build/libs`。普通可执行 JAR 的 `Main-Class` 与类文件须匹配。Boot JAR 须有相应 Boot Launcher、匹配的 `Start-Class` 和应用类。匹配多个时请用户处理歧义。未找到时说明应单独构建的目标。
2. 用选定的 `java`，依次传入源 VM 参数、清单 `jvmArgs`、`-jar`、匹配的 JAR 路径、应用参数。保留空格和重复项，双元素 JVM 选项的值作为下一元素。拒绝覆盖入口的 `-jar`、`-m`、`--module`、`--source`、参数文件与游离主类，核对 JVM 版本支持所选参数。

## 后台实例与只读状态

- 以真实工作树路径和实际服务键标识受管实例。启动前核实归属与存活，已有可验证实例时返回 `already_running`。通过宿主能重新查询、验证和停止的任务或进程组启动，记录关联的宿主任务身份，核对包装器的实际子进程归属。并发操作要通过宿主按目标串行化或原子防重。缺少这些能力时说明限制，归属不明时返回 `unknown`，避免重复启动。跨会话管理取决于宿主。
- 启动后核对宿主确认和短时存活，再报 `started`。快速退出报告错误。状态 `running` 只表示受管实例存活，业务就绪需另行确认。
- 单查状态使用工作树和指定键，清单项、源码或产物消失后仍可查。全查只读清单键，按 UTF-16 码元升序逐项返回，清单索引不可读时报告读取错误。状态查询不扫描入口、不修复、不创建或清理记录。
- 宿主确认当前范围里没有受管实例或原实例已退出时返回 `not_running`。权限不足、启停过渡、历史或旧版归属无法核实则返回 `unknown`，附原因并保留在批量结果中。端口、进程名或裸 PID 不能证明归属。
- 停止时用已核实的宿主任务身份请求正常停止其受管进程树，等待确认退出后返回 `stopped`。已退出返回 `not_running`。入口或清单失效时仍可按已核实身份停止。无法核实或无法确认退出时返回 `unknown` 并说明原因。旧版实例的迁移和清理需用户明确确认。

<!-- 可在此补充团队说明。 -->
