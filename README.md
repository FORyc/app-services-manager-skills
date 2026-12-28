# ASM Skills

本仓维护 Spring Boot 与 Node.js 项目的服务管理 Skill 设计及 v1 格式。设计中，每个工作树共用一份服务清单，每次运行操作定位一个服务。

| 维护入口 | 内容 |
|---|---|
| [初始化流程](docs/initialization-flow.md) | 用户级与项目级入口、服务发现与刷新、单服务运行边界和迁移验收 |
| [v1 格式](docs/format-v1.md) | 初始化请求、六种回执、项目服务清单和引用规则 |
| [入口样件](app-services-init/SKILL.md) | 已交付的用户级 Skill 说明与 YAML 元数据 |
| [初始化 Schema](app-services-init/references/init.schema.json) · [清单 Schema](app-services-init/references/services.schema.json) · [混合项目示例](app-services-init/references/services.example.json) | 可直接读取和校验的 v1 文件 |

## 在本仓校验

使用 Node.js 20 或更高版本和 npm，在仓库根目录运行：

```sh
npm ci
npm test
```

[校验用例](test/format.test.mjs)使用本地 Ajv Draft 2020-12 和 YAML 解析器，覆盖服务清单、请求与回执的 16 个正例和 32 个反例，并核验入口元数据、文件编码与仓内相对链接。依赖安装完成后可离线运行测试。

已交付文档、入口样件、Schema、示例与格式校验。初始化器、项目管理执行器和业务服务启停仍处于设计阶段，真实宿主发现、项目文件生成与跨会话进程管理待实现后验收。
