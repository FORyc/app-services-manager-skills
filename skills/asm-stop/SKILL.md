---
name: asm-stop
description: 跨会话按确定性项目哈希核验进程归属并安全停止指定的受管服务进程树，严禁误杀外部进程。
---

# 安全停止服务（asm-stop）

按 [../asm-init/references/core.md](../asm-init/references/core.md) 定位并读取当前项目的 `_asm-core/services.json`（不存在则提示先执行 `/asm-init` 或 `$asm-init`）；若存在 `_asm-core/rules/stop.md` 则一并遵循。

支持命令式与自然语言：`/asm-stop <target...>`、`/asm-stop all`、“停止 api 和前端”。

## 执行步骤
1. 按公共匹配优先级解析目标；`all` 遍历 `_asm-core/services.json` 中全部服务键。
2. 通过同会话宿主任务句柄，或按确定性 `<project-hash>` 读取本机状态目录下的 `<serviceId>.state.json` 核验归属（PID 存活且启动时间或 `cmdFingerprint` 匹配）。
3. 已确认归属时优雅停止整棵受管进程树（Windows 可在优雅退出超时后对已核验 PID 使用 `taskkill /T /F`），确认退出后返回 `stopped`；核实已退出返回 `not_running`。
4. 若状态缺失、PID 复用不匹配或权限不足，返回 `unknown` 并说明原因，**严禁仅凭端口或进程名误杀外部进程**。
