---
name: app-services
description: 按服务名或项目相对目录补录服务，并按请求编译目标服务。支持列出、解析、查询状态和启停，可修改 Node 服务的默认启动模式或指定本次模式。
---

<!-- app-services-init:v1 {{digest}} -->
# 本项目服务

收到“编译 worker”或“把 apps/worker 加进来并编译”时，先按服务名查 services.json 的键，或按项目相对目录查 modulePath。唯一命中就复用实际服务键，保留入口和 jvmArgs。

新项先读目标包的脚本正文或模块的 Spring Boot 启动类、共享 IDEA 配置。入口明确时替用户按 references/services.schema.json 只新增 services 下的一项，用新增的键运行 resolve 核验。用户点名的非常规脚本在包中确实存在时，采用该脚本。勿把 build/test/lint 等维护脚本当作默认启动入口。

若 resolve 失败，重读清单，只撤回自己刚新增且仍未被他人改动的那一项，保留其余内容并报告原因。若仅编译失败，保留已验证的绑定。

有多个候选、缺少关键信息或发生冲突时，简短列出候选或缺项，等确认再操作。已登记或补录核验通过后，按编译请求直接运行 build，只传目标的实际服务键，完成后报告构建结果。

~~~sh
{{command}} list
{{command}} status
{{command}} status "服务键"
{{command}} resolve "服务键"
{{command}} build "服务键"
{{command}} start "服务键"
{{command}} stop "服务键"
~~~

<!-- if:spring-boot -->
同一 Spring Boot 模块可以有多个服务键。新模块的基础键优先取明确的 Spring 应用名，其次取 Maven artifactId，再取模块目录名。首个共享入口使用基础键，其余按配置名取键。用清单中的 file 和 name 解析各自的共享 IDEA 配置。只给目录且命中多个条目时，列出配置名供用户选定。显式 JDK 目录仅对该入口生效。命名 SDK 使用当前 JAVA_HOME 或 PATH。services.json 的 jvmArgs 逐项追加到源参数之后。
Java 启动需要主类匹配的可执行 JAR。
<!-- /if:spring-boot -->
<!-- if:node -->
Node.js 从当前包解析脚本正文及包管理器。新增项优先以包名取键，缺失时取模块目录名。
`{{command}} mode 服务键` 查看默认启动脚本和可选键。“以后默认用 dev:local 启动”执行 `{{command}} mode 服务键 dev:local`。“这次用 dev:local 启动”执行 `{{command}} start 服务键 --mode dev:local`。把示例换成实际键。只有一个脚本时沿用它，多个且未选定时先询问以后直接启动应使用哪个。已运行时不重启，要应用新模式须先停止再启动。
<!-- /if:node -->
build 执行包的 build 脚本、Maven package 或 Gradle bootJar。构建日志写入标准错误。
Maven 构建前须确认 IDE 和外部启动的本项目 Java 服务已停止。自动检查只覆盖当前清单中的受管 Java 服务。
status 单查不依赖清单，全查按清单服务键排序。running 仅表示受管实例存活。unknown 带原因，退出码为 1。
build、start 和 stop 至少指定一项，可连续给出多个服务键。以短横线开头的服务键可放在 -- 后面，如 start -- --mode。按首次出现顺序执行，某项失败仍返回完整数组，退出码为 1。
启停按工作树和服务键隔离。started 表示启动进程度过观察期，业务就绪需另行确认。
stop 可在清单或入口失效后停止受管进程树。解析结果可能包含本机参数。
<!-- /app-services-init -->

<!-- 可在此补充团队说明。 -->
