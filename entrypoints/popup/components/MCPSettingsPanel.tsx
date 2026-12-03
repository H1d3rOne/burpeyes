import React, { useState, useEffect } from 'react';
import { browser } from 'wxt/browser';
import { FiSave, FiCheckCircle, FiAlertCircle, FiExternalLink } from 'react-icons/fi';
import '../styles/MCPSettingsPanel.css';

interface MCPSettingsPanelProps {
  onClose: () => void;
}

const DEFAULT_URL = 'ws://127.0.0.1:18765';
const DEFAULT_TOKEN = 'burpeyes-local-bridge';

const MCPSettingsPanel: React.FC<MCPSettingsPanelProps> = ({ onClose }) => {
  const [enabled, setEnabled] = useState(false);
  const [url, setUrl] = useState(DEFAULT_URL);
  const [token, setToken] = useState(DEFAULT_TOKEN);
  const [message, setMessage] = useState<{ text: string; isError: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const load = async () => {
      const result = await browser.storage.local.get([
        'mcpBridgeEnabled', 'mcpBridgeUrl', 'mcpBridgeToken',
      ]);
      setEnabled(!!result.mcpBridgeEnabled);
      setUrl(result.mcpBridgeUrl || DEFAULT_URL);
      setToken(result.mcpBridgeToken || DEFAULT_TOKEN);
    };
    void load();
  }, []);

  const handleSave = async () => {
    setSaving(true);
    setMessage(null);
    try {
      await browser.storage.local.set({
        mcpBridgeEnabled: enabled,
        mcpBridgeUrl: url.trim() || DEFAULT_URL,
        mcpBridgeToken: token.trim() || DEFAULT_TOKEN,
      });
      setMessage({ text: 'MCP Bridge 设置已保存，开关更改会立即生效', isError: false });
    } catch (error) {
      setMessage({
        text: `保存失败: ${error instanceof Error ? error.message : String(error)}`,
        isError: true,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mcp-panel">
      <div className="mcp-panel-header">
        <h2>MCP Bridge 设置</h2>
        <button className="mcp-close" onClick={onClose} aria-label="关闭">×</button>
      </div>

      <div className="mcp-panel-body">
        <p className="mcp-intro">
          开启后，扩展会连接本地 MCP Bridge，让 AI Agent 通过 MCP 协议查询抓包数据、
          放行或重放请求。Bridge 需在本地单独运行。
        </p>

        <label className="mcp-toggle-row">
          <span>启用 MCP Bridge</span>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
        </label>

        <label className="mcp-field">
          <span>Bridge 地址（WebSocket）</span>
          <input
            type="text"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder={DEFAULT_URL}
            disabled={!enabled}
          />
        </label>

        <label className="mcp-field">
          <span>连接令牌</span>
          <input
            type="text"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={DEFAULT_TOKEN}
            disabled={!enabled}
          />
          <small>需与 Bridge 端 BURPEYES_BRIDGE_TOKEN 保持一致</small>
        </label>

        <div className="mcp-hint">
          <strong>接入 Agent：</strong>将 <code>mcp-bridge/mcp-config.example.json</code>
          中的配置加入 Agent 的 MCP 配置文件（如 Claude Desktop / WorkBuddy），
          然后运行 <code>node mcp-bridge/src/index.js</code> 启动 Bridge。
          <a
            href="https://modelcontextprotocol.io/quickstart/user"
            target="_blank"
            rel="noopener noreferrer"
            className="mcp-doc-link"
          >
            <FiExternalLink size={13} /> MCP 配置说明
          </a>
        </div>

        {message && (
          <div className={`mcp-message ${message.isError ? 'error' : 'success'}`}>
            {message.isError ? <FiAlertCircle size={15} /> : <FiCheckCircle size={15} />}
            <span>{message.text}</span>
          </div>
        )}

        <button className="mcp-save" onClick={handleSave} disabled={saving}>
          <FiSave size={15} /> {saving ? '保存中…' : '保存设置'}
        </button>
      </div>
    </div>
  );
};

export default MCPSettingsPanel;
