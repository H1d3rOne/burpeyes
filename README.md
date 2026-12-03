# BurpEyes - HTTP 请求分析工具

基于浏览器扩展的轻量级 HTTP/HTTPS 请求拦截、重放、分析与 AI 辅助安全分析工具。无需安装代理软件或证书，加载扩展即可使用。

## 核心功能

- **无证书 HTTPS 抓包**：直接调用 Chromium 原生 `chrome.debugger` Fetch 域捕获流量
- **双模式运行**：拦截模式（暂停请求、修改后放行）与代理模式（仅记录流量）
- **拦截作用域**：可选"全部标签页"或"仅当前标签页"；当前模式下切换标签页时自动迁移拦截，只抓你在看的那个页面
- **请求重放**：修改请求头/请求体后重新发起，并追踪响应
- **正则处理**：对 URL、请求头、请求体、响应头、响应体做正则匹配与替换
- **技术栈指纹识别**：基于规则库识别 Server、Framework、CMS、CDN、安全组件等
- **AI 辅助分析**：接入 OpenAI 兼容 API（OpenAI、DeepSeek、Ollama 等），支持流式输出、自定义提示词模板、配置导入导出
- **编码解码工具**：常用编码转换，本地持久化
- **独立窗口**：支持弹出独立窗口，便于多屏操作

## 技术栈

- 框架：WXT + React 18 + TypeScript
- 样式：TailwindCSS + CSS Modules
- UI：Radix UI + lucide-react
- 网络：Chrome Extension APIs（debugger / webRequest / proxy / scripting / storage）

## 开发

```bash
npm install
npm run dev        # 开发模式
npm run build      # 构建
npm run compile    # TypeScript 类型检查
```

构建产物位于 `build/chrome-mv3/`（非隐藏目录，便于文件选择器选取）。在 `chrome://extensions/` 中开启开发者模式后，点"加载已解压的扩展程序"，选择该目录即可。

> 注意：务必选择 `build/chrome-mv3/` 这个子目录，而不是项目根目录。每次重新构建后，回到 `chrome://extensions/` 点扩展卡片上的刷新按钮加载新版本。

## 支持的浏览器

Chrome、Edge、360 极速、QQ 浏览器等所有基于 Chromium 内核的浏览器。

## MCP Bridge（Agent 集成）

把扩展的抓包能力通过 MCP 协议暴露给 AI Agent，实现「抓取 → 分析 → 改包 → 重放」的闭环。

**三步接入：**

1. 打开扩展弹窗，点击工具栏的 CPU 图标，勾选「启用 MCP Bridge」并保存。
2. 启动 Bridge 服务：
   ```bash
   cd mcp-bridge
   npm install
   node src/index.js
   ```
3. 将 `mcp-bridge/mcp-config.example.json` 的内容合并到 Agent 的 MCP 配置中（Claude Desktop、WorkBuddy、Cursor 等），重启 Agent。

**可用工具（11 个）：**

| 工具 | 说明 |
|---|---|
| `burpeyes_get_status` | 抓包状态、模式、作用域、请求数 |
| `burpeyes_list_requests` | 列出请求，支持状态过滤与分页 |
| `burpeyes_get_request` | 获取单个请求完整详情 |
| `burpeyes_search_requests` | 正则搜索 URL/请求/响应 |
| `burpeyes_get_fingerprints` | 指纹识别历史 |
| `burpeyes_resume_request` | 放行暂停请求（可改包，需确认） |
| `burpeyes_replay_request` | 重放请求（可改包，需确认） |
| `burpeyes_set_mode` | 切换拦截/代理模式 |
| `burpeyes_set_scope` | 切换拦截作用域（all=全部标签页 / current=当前标签页） |
| `burpeyes_set_enabled` | 开关抓包 |
| `burpeyes_clear_requests` | 清空请求（需确认） |

高危操作（放行、重放、清空）必须传 `confirm: true` 才会执行。

Bridge 只监听本机 `127.0.0.1:18765`（扩展作为客户端连上来），通过 token 鉴权；端口与令牌可通过环境变量 `BURPEYES_BRIDGE_PORT` / `BURPEYES_BRIDGE_TOKEN` 覆盖，需与扩展内设置一致。运行 `cd mcp-bridge && npm test` 可执行端到端测试。

> 架构说明：Bridge 是 WebSocket **服务端**，浏览器扩展是客户端。启动 Bridge 后它会在 18765 端口等待，扩展端开启 MCP Bridge 开关后会自动连接。如果 Agent 调用工具时提示"扩展未连接"，先确认 Bridge 已启动、扩展开关已打开、两边 token 一致。

## 路线图

- [x] 引入 MCP Bridge，将抓包能力暴露为 MCP 工具供 Agent 调用
- [ ] 请求/响应数据的持久化与检索
- [ ] 重放结果的异步回传（当前重放通过页面注入发起，结果需在请求列表查看）
- [ ] 按请求维度细化审计日志
