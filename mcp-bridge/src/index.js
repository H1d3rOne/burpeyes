#!/usr/bin/env node
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { ExtensionClient } from './extension-client.js';

// Bridge 监听 localhost 端口，扩展作为客户端连上来
const BRIDGE_PORT = Number(process.env.BURPEYES_BRIDGE_PORT || 18765);
const BRIDGE_HOST = process.env.BURPEYES_BRIDGE_HOST || '127.0.0.1';
const BRIDGE_TOKEN = process.env.BURPEYES_BRIDGE_TOKEN || 'burpeyes-local-bridge';

const client = new ExtensionClient({
  port: BRIDGE_PORT,
  host: BRIDGE_HOST,
  token: BRIDGE_TOKEN,
  onConnectionChange: (connected) => {
    log(connected ? '扩展已连接' : '扩展断开，等待扩展重新连接…');
  },
});

function log(message) {
  console.error(`[BurpEyes MCP] ${message}`);
}

// ============ 工具定义 ============
const TOOLS = [
  {
    name: 'burpeyes_get_status',
    description:
      '获取 BurpEyes 抓包状态：拦截器是否启用、当前模式（拦截/代理）、已连接状态、捕获请求数量与暂停数量。调用其他工具前建议先确认状态。',
    inputSchema: { type: 'object', properties: {} },
    method: 'get_status',
  },
  {
    name: 'burpeyes_list_requests',
    description:
      '列出已捕获的 HTTP 请求，返回方法、URL、状态、请求头、响应头、原始请求与响应。支持按状态过滤和分页。',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['all', 'paused', 'finished'],
          description: '按状态过滤：all=全部，paused=等待放行，finished=已完成。默认 all。',
        },
        limit: { type: 'number', description: '返回条数上限，默认 50，最大 200。' },
        offset: { type: 'number', description: '偏移量，用于分页，默认 0。' },
      },
    },
    method: 'list_requests',
  },
  {
    name: 'burpeyes_get_request',
    description: '根据请求 ID 获取单个请求的完整详情（含原始请求与响应）。',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: '请求 ID，来自 list_requests。' } },
      required: ['id'],
    },
    method: 'get_request',
  },
  {
    name: 'burpeyes_search_requests',
    description:
      '用正则表达式在所有捕获请求的 URL、请求体或响应体中搜索，返回匹配项及匹配文本。适合查找敏感信息、错误、特定参数。',
    inputSchema: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: '正则表达式，例如 "(?i)api[_-]?key" 或 "password=.*".' },
        field: {
          type: 'string',
          enum: ['all', 'url', 'request', 'response'],
          description: '搜索范围，默认 all。',
        },
        caseSensitive: { type: 'boolean', description: '是否区分大小写，默认 false。' },
        limit: { type: 'number', description: '返回条数上限，默认 20，最大 100。' },
      },
      required: ['pattern'],
    },
    method: 'search_requests',
  },
  {
    name: 'burpeyes_resume_request',
    description:
      '放行一个被拦截（paused）的请求，可选择修改请求头和请求体后放行。高危操作：会真实发出请求，请确认后再调用。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '请求 ID。' },
        headers: {
          type: 'array',
          items: { type: 'object', properties: { name: { type: 'string' }, value: { type: 'string' } }, required: ['name', 'value'] },
          description: '替换后的请求头数组（可选，不传则使用原始请求头）。',
        },
        postData: { type: 'string', description: '替换后的请求体（可选）。' },
        confirm: { type: 'boolean', description: '安全确认，必须为 true 才会执行。' },
      },
      required: ['id', 'confirm'],
    },
    method: 'resume_request',
    destructive: true,
  },
  {
    name: 'burpeyes_replay_request',
    description:
      '在浏览器页面上下文重放一个已捕获的请求（携带当前 Cookie），支持修改请求头和请求体。高危操作：会真实发出请求，请确认后再调用。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '要重放的请求 ID。' },
        headers: {
          type: 'array',
          items: { type: 'object', properties: { name: { type: 'string' }, value: { type: 'string' } }, required: ['name', 'value'] },
          description: '替换后的请求头（可选）。',
        },
        rawRequest: { type: 'string', description: '自定义原始请求文本（可选，用于完全改写请求）。' },
        confirm: { type: 'boolean', description: '安全确认，必须为 true 才会执行。' },
      },
      required: ['id', 'confirm'],
    },
    method: 'replay_request',
    destructive: true,
  },
  {
    name: 'burpeyes_set_mode',
    description:
      '切换抓包模式：intercept=拦截模式（暂停请求等待放行），proxy=代理模式（仅记录不拦截）。',
    inputSchema: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['intercept', 'proxy'], description: '目标模式。' },
      },
      required: ['mode'],
    },
    method: 'set_mode',
    destructive: true,
  },
  {
    name: 'burpeyes_set_scope',
    description:
      '切换拦截作用域：all=拦截所有标签页，current=仅拦截当前活动标签页（切换标签页时自动跟随）。',
    inputSchema: {
      type: 'object',
      properties: {
        scope: { type: 'string', enum: ['all', 'current'], description: '目标作用域。' },
      },
      required: ['scope'],
    },
    method: 'set_scope',
    destructive: true,
  },
  {
    name: 'burpeyes_set_enabled',
    description: '开启或关闭 BurpEyes 抓包功能。',
    inputSchema: {
      type: 'object',
      properties: { enabled: { type: 'boolean', description: 'true=开启，false=关闭。' } },
      required: ['enabled'],
    },
    method: 'set_enabled',
    destructive: true,
  },
  {
    name: 'burpeyes_get_fingerprints',
    description: '获取 HTTP 响应指纹识别历史（技术栈、服务器、CMS、CDN、安全组件等）。',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'number', description: '返回条数上限，默认 20，最大 100。' } },
    },
    method: 'get_fingerprints',
  },
  {
    name: 'burpeyes_clear_requests',
    description: '清空所有已捕获的请求。高危操作（不可恢复），需要 confirm=true。',
    inputSchema: {
      type: 'object',
      properties: { confirm: { type: 'boolean', description: '安全确认，必须为 true 才会执行。' } },
      required: ['confirm'],
    },
    method: 'clear_requests',
    destructive: true,
  },
];

const toolByMethod = new Map(TOOLS.map((t) => [t.name, t]));

const server = new Server(
  { name: 'burpeyes-mcp', version: '0.1.0' },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args = {} } = request.params;
  const tool = toolByMethod.get(name);

  if (!tool) {
    return { content: [{ type: 'text', text: `未知工具: ${name}` }], isError: true };
  }

  // 高危操作必须显式确认
  if (tool.destructive && !['burpeyes_set_mode', 'burpeyes_set_scope', 'burpeyes_set_enabled'].includes(tool.name)) {
    if (args.confirm !== true) {
      return {
        content: [
          {
            type: 'text',
            text: `⚠️ 工具 ${name} 会执行真实操作（发出请求或清除数据）。如确认执行，请再次调用并设置 confirm=true。`,
          },
        ],
        isError: false,
      };
    }
  }

  // 记录审计日志（stderr）
  log(`调用 ${name} 参数 ${JSON.stringify(args)}`);

  try {
    const result = await client.call(tool.method, args);
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`工具 ${name} 失败: ${message}`);
    return {
      content: [{ type: 'text', text: `调用失败: ${message}` }],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  log(`MCP Server 已启动，监听 ${BRIDGE_HOST}:${BRIDGE_PORT} 等待扩展连接`);
  client.listen();
}

main().catch((error) => {
  log(`启动失败: ${error instanceof Error ? error.stack : error}`);
  process.exit(1);
});

// 退出时清理
process.on('SIGINT', () => {
  client.close();
  process.exit(0);
});
process.on('SIGTERM', () => {
  client.close();
  process.exit(0);
});
