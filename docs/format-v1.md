# ASM 初始化入口与项目服务清单 v1

这份约定确定用户级 `app-services-init` 的调用方式，以及项目级 `app-services` 消费的 `services.json`。服务范围为 Spring Boot 和 Node.js。一个工作树生成一份清单，其中可以同时包含两类服务。[项目级初始化流程](initialization-flow.md)

## 用户级入口

入口文件名为 `app-services-init/SKILL.md`，安装在宿主的用户技能目录。初始化和刷新共用这个入口。日常启停、状态和日志由项目里的 `app-services` 处理。

```yaml
name: app-services-init
description: 在用户要求接入仓库或刷新服务清单时，按 Spring Boot 和 Node.js 项目配置初始化或更新项目级 app-services Skill。
```

在项目里说“初始化本项目的服务管理”对应空请求 `{}`。需要显式指定目录时使用以下参数。示例假定当前目录就是要接入的项目根。

```json
{
  "projectRoot": ".",
  "skillDir": ".agents/skills"
}
```

| 参数 | v1 规则 |
|---|---|
| `projectRoot` | 可选。省略时取当前 Git 工作树根，无法判断时请用户指定。显式值接受绝对路径，或相对调用目录的路径，也适用于非 Git 项目。 |
| `skillDir` | 可选。它是相对项目根的技能父目录，例如 `.agents/skills`。显式指定时需能被当前宿主加载。省略时先沿用项目已有且可发现的目录，再采用宿主默认目录。最终清单是 `<skillDir>/app-services/services.json`。 |

首次生成、成功更新和无变化分别返回 `created`、`updated`、`unchanged`。三者都返回清单相对路径 `manifest`、完整服务键列表 `serviceIds` 以及实际差异 `changes`。首次生成时 `added` 等于 `serviceIds`。同键内容发生变化才计入 `changed`，无变化时三个差异列表均为空。

```json
{
  "status": "created",
  "manifest": ".agents/skills/app-services/services.json",
  "serviceIds": [
    "api",
    "web"
  ],
  "changes": {
    "added": [
      "api",
      "web"
    ],
    "changed": [],
    "removed": []
  }
}
```

待用户选择返回 `needs_input`，新项目没有可管理服务返回 `no_services`，无效配置、未知清单版本或写入失败返回 `error`。这三种结果只带 `status` 和非空的 `messages` 数组，保留原有文件。用户对候选入口的选择通过当前对话补充，随后重新核验。已有清单突然扫空按 `needs_input` 处理。

```json
{
  "status": "needs_input",
  "messages": [
    "apps/web 有 dev:local 和 dev:mock 两个可用脚本，请选择本项目的默认启动入口。"
  ]
}
```

## 项目服务清单

顶层固定为数字 `schemaVersion: 1` 和非空的 `services` 对象。`services` 的键是项目内唯一、区分大小写的调用名，首尾无空白。模块路径决定工作目录，因此服务键可以保留 `@team/web` 这样的名字。每个服务只有 `type`、`modulePath` 和 `entry` 三个必填字段。

```json
{
  "schemaVersion": 1,
  "services": {
    "api": {
      "type": "spring-boot",
      "modulePath": "apps/api",
      "entry": {
        "kind": "boot-module",
        "buildFile": "pom.xml",
        "mainClass": "com.example.api.ApiApplication"
      }
    },
    "web": {
      "type": "node",
      "modulePath": "apps/web",
      "entry": {
        "kind": "package-script",
        "script": "dev"
      }
    }
  }
}
```

| `entry.kind` | 适用类型 | 入口字段与解析方式 |
|---|---|---|
| `boot-module` | `spring-boot` | `buildFile` 为模块内的 `pom.xml`、`build.gradle` 或 `build.gradle.kts`。可加 `mainClass` 固定完整启动类名。省略时由构建配置或扫描唯一确定，歧义时返回候选。 |
| `idea-run` | `spring-boot` | `file` 是相对项目根的共享运行配置 XML，`name` 是文件中精确匹配的配置名。例如 `.run/Api.run.xml` 中的 `Api Dev`。个人 `.idea/workspace.xml` 仅用于发现候选。 |
| `package-script` | `node` | `script` 是 `<modulePath>/package.json` 的 `scripts` 键，例如 `dev` 或 `dev:local`。包管理器和命令正文按当前项目解析。 |
| `asm-config` | 两类均可 | `file` 是项目根生效的 ASM 配置文件，`name` 是其中规范化的服务名。该条目须声明可解析的启动入口。仅包含端口或 Profile 的条目用于参数覆盖，服务本身仍绑定到前三种入口之一。 |

ASM 配置沿用原加载顺序，依次为 `.app-services-mcp.yaml`、`.app-services-mcp.yml`、`.spring-mcp.yaml`、`.spring-mcp.yml`。明确选择的入口优先，其他运行参数仍从原配置读取。清单不保存命令正文、环境值、绝对路径、PID 或日志。[现有配置加载实现](https://github.com/FORyc/app-services-manager-mcp/blob/5923c25d32a74729b0a5e826247c6ebf02d97990/src/discovery/projectConfig.ts)

## 文件校验与刷新

- `modulePath` 使用相对项目根的路径，根模块写 `.`。目录分隔符统一为 `/`。普通相对路径不含盘符、反斜线、空路径段、`.` 或 `..` 段。清单和入口对象逐层拒绝未知字段。解码 JSON 时另外拒绝重复键，避免解析器悄然覆盖同名服务。
- 初始化器和项目执行入口都要对照实际工作树核验模块与引用，包括链接解析后的路径、共享 IDEA 配置名、启动类、构建描述文件或 `scripts` 键。JSON Schema 校验的是文件结构，不能证明引用在磁盘上存在。
- 已有服务键和有效选择在刷新时保留。脚本正文、端口或 Profile 值改变时，下次运行读取新值。模块移动、脚本改名或被移除时先指出失效引用，再由用户确认新的绑定。遇到同名手写 Skill 时先列出冲突。初始化期间只读取项目配置和生成技能文件。
- 新生成的服务键和回执列表按 UTF-16 码元升序排列，JSON 使用两空格缩进。文件为 UTF-8 无 BOM、LF、末尾换行。相同有效输入不重写文件，不产生时间戳差异。

## 配套格式文件

[用户级入口样件](../app-services-init/SKILL.md)给出了完整初始化约定。[初始化 Schema](../app-services-init/references/init.schema.json) 的 `#/$defs/request` 和 `#/$defs/result` 分别校验请求与回执。[服务清单 Schema](../app-services-init/references/services.schema.json) 校验项目清单，[混合项目示例](../app-services-init/references/services.example.json)可直接读取。

两份 Schema 均采用 JSON Schema Draft 2020-12。按[仓库校验说明](../README.md)安装开发依赖后，即可离线运行 16 个正例和 32 个反例，并检查入口 YAML 元数据、文本编码和仓内链接。真实宿主发现、文件生成与服务启停属于后续实现验收。
