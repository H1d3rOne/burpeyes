import { WebSocketServer } from 'ws';

/**
 * 与 BurpEyes 浏览器扩展通信的 WebSocket 服务端。
 *
 * 角色：Bridge 监听本地端口，扩展（service worker）作为客户端主动连上来。
 * 连接建立后，Bridge 通过这条连接向扩展下发 JSON-RPC 调用并等待响应。
 */
export class ExtensionClient {
  constructor({
    port = 18765,
    host = '127.0.0.1',
    token = 'burpeyes-local-bridge',
    timeoutMs = 30000,
    onConnectionChange = () => {},
  } = {}) {
    this.port = Number(port);
    this.host = host;
    this.token = token;
    this.timeoutMs = timeoutMs;
    this.onConnectionChange = onConnectionChange;

    this.wss = null;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.connected = false;
  }

  /** 启动监听（扩展会连上来） */
  listen() {
    if (this.wss) return;

    this.wss = new WebSocketServer({
      host: this.host,
      port: this.port,
      verifyClient: (info, callback) => {
        let token;
        try {
          token = new URL(info.req.url, 'http://localhost').searchParams.get('token');
        } catch {
          callback(false, 400, 'Bad request');
          return;
        }
        if (token !== this.token) {
          this._log(`拒绝非法令牌的连接`);
          callback(false, 401, 'Unauthorized');
          return;
        }
        callback(true);
      },
    });

    this.wss.on('connection', (ws) => {
      // 只允许一个扩展连接；新连接替换旧连接
      if (this.ws && this.ws !== ws) {
        try { this.ws.close(); } catch { /* 忽略 */ }
      }
      this.ws = ws;
      this.connected = true;
      this._log('BurpEyes 扩展已连接');
      this.onConnectionChange(true);

      ws.on('message', (data) => {
        let msg;
        try {
          msg = JSON.parse(data.toString());
        } catch {
          return;
        }
        if (!msg || msg.jsonrpc !== '2.0' || msg.id === undefined) return;

        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);

        if (msg.error) {
          entry.reject(new Error(msg.error.message || `RPC error ${msg.error.code}`));
        } else {
          entry.resolve(msg.result);
        }
      });

      ws.on('close', () => {
        if (this.ws !== ws) return;
        this.ws = null;
        this.connected = false;
        this._log('扩展断开连接');
        this.onConnectionChange(false);
        this._rejectAll('扩展连接已断开');
      });

      ws.on('error', (error) => {
        this._log(`WebSocket 错误: ${error.message}`);
      });
    });

    this.wss.on('error', (error) => {
      this._log(`监听 ${this.host}:${this.port} 失败: ${error.message}`);
    });
  }

  /** 发送 RPC 调用，等待扩展响应 */
  async call(method, params = {}) {
    if (!this.connected || !this.ws || this.ws.readyState !== 1 /* OPEN */) {
      throw new Error(
        'BurpEyes 扩展未连接。请确认：1) 扩展已加载且抓包已启用；2) 扩展设置里的 MCP Bridge 已打开；3) 扩展的 Bridge 地址指向 ws://127.0.0.1:' + this.port + '。'
      );
    }

    const id = this.nextId++;
    const message = { jsonrpc: '2.0', id, method, params };

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`调用 ${method} 超时（${this.timeoutMs}ms）`));
      }, this.timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      try {
        this.ws.send(JSON.stringify(message));
      } catch (error) {
        this.pending.delete(id);
        clearTimeout(timer);
        reject(error);
      }
    });
  }

  _rejectAll(reason) {
    for (const [id, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.reject(new Error(reason));
      this.pending.delete(id);
    }
  }

  _log(message) {
    // MCP 的 stdout 是协议通道，日志只能走 stderr
    console.error(`[BurpEyes Bridge] ${message}`);
  }

  close() {
    this._rejectAll('Bridge 已关闭');
    if (this.ws) {
      try { this.ws.close(); } catch { /* 忽略 */ }
      this.ws = null;
    }
    if (this.wss) {
      try { this.wss.close(); } catch { /* 忽略 */ }
      this.wss = null;
    }
  }
}
