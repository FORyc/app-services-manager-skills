---
name: app-services-init
description: 在用户要求接入仓库或刷新服务清单时，按 Spring Boot 和 Node.js 项目配置初始化或更新项目级 app-services Skill。
---

# 初始化项目服务管理

“初始化本项目的服务管理”和“刷新本项目的服务清单”使用同一个入口。输入和返回值遵循 [初始化格式](references/init.schema.json)。

1. `projectRoot` 可省略，默认当前 Git 工作树根。显式路径相对调用目录解析，也接受绝对路径。无法定位根目录时请用户指定。`skillDir` 是项目根下的技能父目录。显式选择优先，其次沿用已有且宿主可发现的约定，最后取宿主默认值。写入前核验真实路径仍在目标项目内，包括已有目录链接。
2. 依次查找 `.app-services-mcp.yaml`、`.app-services-mcp.yml`、`.spring-mcp.yaml`、`.spring-mcp.yml`，采用第一份存在的项目配置。优先使用其中明确声明的服务选择和设置，再读 Maven、Gradle、共享 IDEA 运行配置、Node.js workspace 及 `package.json`。初始化只检查项目文件，无需运行仓库的启动、安装或构建脚本。
3. 按 [服务清单结构](references/services.schema.json) 生成 `<skillDir>/app-services/services.json`。参照[混合项目示例](references/services.example.json)。使用项目内唯一的服务键，保留有效的旧键和已选入口。只保存入口引用。检查模块和入口确实存在、技术栈匹配且位于当前工作树，Node.js 的脚本必须是目标包的 `scripts` 自有键。
4. 具体端口、Profile、命令正文和环境值由运行时从源配置取得。个人工作区里的 IDEA 配置可用于发现候选，持久引用采用可共享的配置。仅个人配置才能复现的启动方式，先请用户选择可共享入口。重名、原引用失效或同名手写 Skill 有覆盖风险时，列出具体差异与可选项，收到选择后重新核验。
5. 与项目管理说明和发行包提供的执行入口一起校验后写入。清单仅接受数字版本 1，逐层拒绝未知字段和重复 JSON 键。新项目没有可管理服务时返回 `no_services`。已有清单突然扫空时返回 `needs_input` 并保留原件。未知版本或无效配置返回 `error`。中途失败保留原有可用文件。
6. 成功回执的 `serviceIds` 是写入后或已存在的完整服务键列表。`changes` 按服务键比较清单，分别列新增、同键内容变更和移除。首次生成时 `added` 等于 `serviceIds`。列表和新生成清单的服务键按 UTF-16 码元升序排列。相同有效输入返回 `unchanged`，保留手工说明、已有文件内容和时间戳。新写文件统一为 UTF-8 无 BOM、LF、末尾换行，JSON 缩进两空格。
