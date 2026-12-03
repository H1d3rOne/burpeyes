import { browser } from 'wxt/browser';

/**
 * MCP Bridge 通信通道
 *
 * 扩展（service worker）作为 WebSocket 客户端，主动连接本地 MCP Bridge。
 * 采用 JSON-RPC 2.0 风格的消息格式，Bridge 下发 method，扩展执行后回传 result / error。
 *
 * MV3 service worker 会被系统休眠，因此：
 * 1. 断线后自动重连
 * 2. 借助 chrome.alarms 定时唤醒检查连接并发心跳
 */

export const DEFAULT_BRIDGE_URL = 'ws://127.0.0.1:18765';
export const DEFAULT_BRIDGE_TOKEN = 'burpeyes-local-bridge';

const RECONNECT_DELAY_MS = 5000;
const ALARM_NAME = 'burpeyes-mcp-bridge-keepalive';
const ALARM_PERIOD_MINUTES = 1 / 60; // 每秒一次（MV3 最小周期为 30s，实际会被节流）

export interface RpcCommand {
  jsonrpc: '2.0';
  id: string | number;
  method: string;
  params?: Record<string, unknown>;
}

export interface RpcError {
  code: number;
  message: string;
}

export interface RpcResponse {
  jsonrpc: '2.0';
  id: string | number;
  result?: unknown;
  error?: RpcError;
}

export type CommandHandler = (
  method: string,
  params: Record<string, unknown>
) => Promise<unknown>;

let socket: WebSocket | null = null;
let commandHandler: CommandHandler | null = null;
let bridgeUrl: string = DEFAULT_BRIDGE_URL;
let bridgeToken: string = DEFAULT_BRIDGE_TOKEN;
let enabled = false;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let lastHeartbeat = 0;

function isConnected(): boolean {
  return socket !== null && socket.readyState === WebSocket.OPEN;
}

function scheduleReconnect(): void {
  if (!enabled || reconnectTimer !== null) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, RECONNECT_DELAY_MS);
}

async function handleMessage(raw: string): Promise<void> {
  let command: RpcCommand;
  try {
    command = JSON.parse(raw) as RpcCommand;
  } catch {
    return;
  }

  if (!command || command.jsonrpc !== '2.0' || !command.method) return;

  // Bridge 发来的心跳，回一个带特殊 id 的 pong
  if (command.method === 'ping') {
    send({
      jsonrpc: '2.0',
      id: command.id,
      result: { pong: true, timestamp: Date.now() },
    });
    return;
  }

  if (!commandHandler) {
    send({
      jsonrpc: '2.0',
      id: command.id,
      error: { code: -32000, message: 'Bridge command handler not ready' },
    });
    return;
  }

  try {
    const result = await commandHandler(command.method, command.params ?? {});
    send({ jsonrpc: '2.0', id: command.id, result });
  } catch (error) {
    send({
      jsonrpc: '2.0',
      id: command.id,
      error: {
        code: -32001,
        message: error instanceof Error ? error.message : String(error),
      },
    });
  }
}

function send(message: RpcResponse | RpcCommand): void {
  if (!isConnected()) return;
  try {
    socket!.send(JSON.stringify(message));
  } catch (error) {
    console.error('[BurpEyes MCP] 发送消息失败:', error);
  }
}

function connect(): void {
  if (!enabled || isConnected() || socket?.readyState === WebSocket.CONNECTING) return;

  try {
    const url = `${bridgeUrl}?token=${encodeURIComponent(bridgeToken)}`;
    const ws = new WebSocket(url);
    socket = ws;

    ws.onopen = () => {
      console.log(`[BurpEyes MCP] 已连接 Bridge: ${bridgeUrl}`);
      lastHeartbeat = Date.now();
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
    };

    ws.onmessage = (event) => {
      lastHeartbeat = Date.now();
      void handleMessage(String(event.data));
    };

    ws.onerror = () => {
      // onclose 会紧随其后统一处理重连
    };

    ws.onclose = () => {
      if (socket === ws) socket = null;
      scheduleReconnect();
    };
  } catch (error) {
    console.error('[BurpEyes MCP] 连接失败:', error);
    scheduleReconnect();
  }
}

async function ensureAlarm(): Promise<void> {
  try {
    const existing = await browser.alarms.get(ALARM_NAME);
    if (!existing) {
      await browser.alarms.create(ALARM_NAME, {
        periodInMinutes: ALARM_PERIOD_MINUTES,
      });
    }
  } catch (error) {
    console.error('[BurpEyes MCP] 创建保活定时器失败:', error);
  }
}

/**
 * 启动 Bridge 通道
 */
export async function startBridge(
  handler: CommandHandler,
  options?: { url?: string; token?: string }
): Promise<void> {
  commandHandler = handler;
  if (options?.url) bridgeUrl = options.url;
  if (options?.token) bridgeToken = options.token;
  enabled = true;

  await ensureAlarm();
  connect();
}

/**
 * 停止 Bridge 通道
 */
export function stopBridge(): void {
  enabled = false;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (socket) {
    try {
      socket.close();
    } catch {
      // 忽略
    }
    socket = null;
  }
}

/**
 * 供 alarms 回调调用：保持连接，长时间无心跳则主动重连
 */
export function keepAlive(): void {
  if (!enabled) return;
  if (!isConnected()) {
    connect();
    return;
  }
  // 超过 2 分钟没有任何消息，认为连接已僵死
  if (Date.now() - lastHeartbeat > 2 * 60 * 1000) {
    try {
      socket!.close();
    } catch {
      // 忽略
    }
    socket = null;
    connect();
  }
}

export function isBridgeConnected(): boolean {
  return isConnected();
}
