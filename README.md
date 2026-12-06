# antigravity-kit

自用 Antigravity 插件与 Explore 框架整合包，包含 4 个常用插件（Skill / Rules / MCP / UI 增强）与 1 个自建工作区 Explorer 侧边栏插件，支持新机器一键同步部署。

## 一键安装

```bash
git clone https://github.com/CYFearless/antigravity-kit.git
cd antigravity-kit
./install.sh
```

脚本会将 `plugins/` 下的 5 个插件同步至 `~/.gemini/config/plugins/`，并自动在 `~/.gemini/config/config.json` 中启用全部插件（保留已有的 `sidecars`、`userSettings` 与其他插件配置）。

### 安装选项

- 默认运行 `./install.sh` 时，若目标目录已存在 `obsidian-prism/config.json`，会**保留你当前机器的本地主题/UI 配置**。
- 如需用仓库内的预设覆盖本地 `obsidian-prism/config.json`，执行：
  ```bash
  ./install.sh --overwrite-config
  ```

### 全新机器补充步骤

安装完成后重启 Antigravity 即可生效。如果在全新的机器上需要启用 `agy-powertools` 或 `obsidian-prism` 的原生 UI 注入 / CDP 守护进程，可按需补跑：

```bash
sh ~/.gemini/config/plugins/agy-powertools/install.sh
node ~/.gemini/config/plugins/obsidian-prism/tools/install-plugin.cjs --install
```

## 包含组件

| 组件 | 版本 | 用途 | 上游仓库 | 原许可证 |
| :--- | :--- | :--- | :--- | :--- |
| `agy-fast` | `0.3.4` | 批量搜索、原子多处编辑、大纲切片读取、并发命令检查与加速规则 | [INK-Q/agy-fast](https://github.com/INK-Q/agy-fast) | MIT |
| `ponytail` | `5.3.3` | 极简高级开发模式规则与代码评审/仓库审计/债务清理等 6 个 Skill | [DietrichGebert/ponytail](https://github.com/DietrichGebert/ponytail) | MIT |
| `agy-powertools` | `2.19.19` | 原生 UI 增强、会话分支（`branch-session`）、上下文遥测与用量面板 | [WhiteBr1ck/agy-powertools](https://github.com/WhiteBr1ck/agy-powertools) | MIT |
| `obsidian-prism` | `1.0.9-beta.5` | 光学动效主题、512K 遥测管、推理力度滑块（内置个人 `config.json` 预设） | [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism) | GPL-3.0-only |
| `workspace-explorer` | `1.0.0` | 自建侧边栏 Explore 框架：目录树、全文搜索、Markdown/代码预览编辑、SQLite/PPTX/CSV 预览、Quote-to-chat | 自建 | Custom |
