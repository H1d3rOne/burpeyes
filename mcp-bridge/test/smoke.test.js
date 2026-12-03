import { test } from 'node:test';
import assert from 'node:assert/strict';
import { URL } from 'node:url';
import WebSocket from 'ws';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const PORT = 18767; // 与默认端口不同，避免冲突
const TOKEN = 'test-token';

/** 模拟 BurpEyes 扩展：作为客户端连到 Bridge，响应 RPC */
function startMockExtension() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}?token=${TOKEN}`);
    const timer = setTimeout(() => reject(new Error('模拟扩展连接超时')), 5000);
    ws.on('error', (e) => { clearTimeout(timer); reject(e); });
    ws.on('open', () => { clearTimeout(timer); resolve(ws); });
    ws.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      let result;
      switch (msg.method) {
        case 'get_status':
          result = { interceptorEnabled: true, mode: 'intercept', requestCount: 2, pausedCount: 1 };
          break;
        case 'list_requests':
          result = {
            total: 2,
            requests: [
              { id: 'r1', method: 'GET', url: 'https://example.com/api?key=secret', status: 'finished' },
              { id: 'r2', method: 'POST', url: 'https://example.com/login', status: 'paused' },
            ],
          };
          break;
        case 'clear_requests':
          result = { cleared: true };
          break;
        case 'set_scope':
          result = { scope: msg.params.scope, message: '作用域已切换' };
          break;
        default:
          result = { ok: true, method: msg.method };
      }
      ws.send(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }));
    });
  });
}

test('MCP Bridge 端到端：工具列表、只读调用、高危确认机制', { timeout: 25000 }, async () => {
  const transport = new StdioClientTransport({
    command: 'node',
    args: ['src/index.js'],
    cwd: new URL('..', import.meta.url).pathname,
    env: {
      ...process.env,
      BURPEYES_BRIDGE_PORT: String(PORT),
      BURPEYES_BRIDGE_TOKEN: TOKEN,
    },
    stderr: 'pipe',
  });
  const mcpClient = new Client({ name: 'smoke-test', version: '1.0.0' });
  await mcpClient.connect(transport);

  let mockWs;
  try {
    // 1) 列出工具
    const { tools } = await mcpClient.listTools();
    const names = tools.map((t) => t.name);
    assert.ok(names.includes('burpeyes_get_status'));
    assert.ok(names.includes('burpeyes_list_requests'));
    assert.ok(names.includes('burpeyes_resume_request'));
    assert.ok(names.includes('burpeyes_set_scope'));
    assert.equal(tools.length, 11);

    // 2) 模拟扩展连到 Bridge（Bridge 现在是 WS 服务端）
    mockWs = await startMockExtension();
    await new Promise((r) => setTimeout(r, 300));

    // 3) 只读工具调用
    const statusResult = await mcpClient.callTool({ name: 'burpeyes_get_status', arguments: {} });
    assert.equal(statusResult.isError, undefined);
    const status = JSON.parse(statusResult.content[0].text);
    assert.equal(status.mode, 'intercept');

    const listResult = await mcpClient.callTool({
      name: 'burpeyes_list_requests',
      arguments: { status: 'all', limit: 10 },
    });
    const list = JSON.parse(listResult.content[0].text);
    assert.equal(list.requests.length, 2);

    // 4) 高危操作：不带 confirm 被拦截
    const blocked = await mcpClient.callTool({
      name: 'burpeyes_clear_requests',
      arguments: {},
    });
    assert.match(blocked.content[0].text, /confirm=true/);

    // 5) 高危操作：带 confirm 执行
    const cleared = await mcpClient.callTool({
      name: 'burpeyes_clear_requests',
      arguments: { confirm: true },
    });
    const clearedResult = JSON.parse(cleared.content[0].text);
    assert.equal(clearedResult.cleared, true);

    // 6) 作用域切换：不需要 confirm，参数透传
    const scopeResult = await mcpClient.callTool({
      name: 'burpeyes_set_scope',
      arguments: { scope: 'current' },
    });
    const scopeData = JSON.parse(scopeResult.content[0].text);
    assert.equal(scopeData.scope, 'current');

    console.log('  ✓ 工具列表 / 只读调用 / 参数传递 / 高危确认 / 作用域切换 全部通过');
  } finally {
    if (mockWs) mockWs.close();
    await mcpClient.close();
  }
});
