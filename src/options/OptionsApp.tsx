import { useCallback, useEffect, useState } from 'react';
import {
  EXTENSION_NAME,
  EXTENSION_VERSION,
  PHASE_LABEL,
} from '@/shared/constants';
import type { ExtensionSettings } from '@/shared/types';

const empty: ExtensionSettings = {
  enabled: true,
  targetLang: 'zh-CN',
  bilingual: false,
  fontSize: 20,
  stylePreset: 'outline',
  opacity: 1,
  positionBottomPx: 64,
  apiBaseUrl: '',
  apiModel: '',
  apiKey: '',
  glossary: {},
};

function glossaryToText(g: Record<string, string>): string {
  return Object.entries(g)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
}

function textToGlossary(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx <= 0) continue;
    out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
  return out;
}

export function OptionsApp() {
  const [settings, setSettings] = useState<ExtensionSettings>(empty);
  const [glossaryText, setGlossaryText] = useState('');
  const [cacheLabel, setCacheLabel] = useState('—');
  const [msg, setMsg] = useState('');

  const refresh = useCallback(async () => {
    const res = await chrome.runtime.sendMessage({ type: 'GET_SETTINGS' });
    if (res?.settings) {
      setSettings(res.settings);
      setGlossaryText(glossaryToText(res.settings.glossary ?? {}));
    }
    const stats = await chrome.runtime.sendMessage({ type: 'CACHE_STATS' });
    if (stats?.stats) {
      const mb = (stats.stats.bytes / (1024 * 1024)).toFixed(2);
      setCacheLabel(`${stats.stats.count} 条 · 约 ${mb} MB（页面 IndexedDB 估算）`);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function saveApi(): Promise<void> {
    setMsg('保存中…');
    const res = await chrome.runtime.sendMessage({
      type: 'SET_SETTINGS',
      payload: {
        apiBaseUrl: settings.apiBaseUrl.trim(),
        apiModel: settings.apiModel.trim(),
        apiKey: settings.apiKey,
      },
    });
    if (res?.ok) {
      setMsg(
        '已保存到 chrome.storage.local（不是保险箱）。若浏览器弹出权限请求，请允许访问你的翻译 API 域名。',
      );
      if (res.settings) setSettings(res.settings);
    } else {
      setMsg(res?.error ?? '保存失败');
    }
  }

  async function saveGlossary(): Promise<void> {
    const glossary = textToGlossary(glossaryText);
    const res = await chrome.runtime.sendMessage({
      type: 'SET_SETTINGS',
      payload: { glossary },
    });
    setMsg(res?.ok ? '术语表已保存' : '术语表保存失败');
    if (res?.settings) setSettings(res.settings);
  }

  async function clearCache(): Promise<void> {
    await chrome.runtime.sendMessage({ type: 'CLEAR_CACHE' });
    // Also notify youtube tabs to clear page IDB
    const tabs = await chrome.tabs.query({
      url: ['https://www.youtube.com/*', 'https://youtube.com/*'],
    });
    for (const tab of tabs) {
      if (tab.id != null) {
        void chrome.tabs
          .sendMessage(tab.id, { type: 'CLEAR_CACHE' })
          .catch(() => undefined);
      }
    }
    setMsg('已请求清空缓存');
    await refresh();
  }

  return (
    <div className="options">
      <header>
        <h1>
          {EXTENSION_NAME} · 设置
          <span className="badge">{PHASE_LABEL}</span>
        </h1>
        <p className="muted">v{EXTENSION_VERSION}</p>
      </header>

      <section className="panel">
        <h2>API 配置（OpenAI 兼容）</h2>
        <p className="hint">
          Key 仅保存在本机 chrome.storage.local，扩展会在 Service Worker
          中发起请求，不会把 Key 注入到 YouTube 页面。这不是安全保险箱。
          保存后会按需申请该 API 域名的 optional host permission。
        </p>
        <label>
          API Base URL
          <input
            type="url"
            placeholder="https://api.deepseek.com/v1"
            value={settings.apiBaseUrl}
            onChange={(e) =>
              setSettings({ ...settings, apiBaseUrl: e.target.value })
            }
          />
        </label>
        <label>
          模型
          <input
            type="text"
            placeholder="deepseek-chat"
            value={settings.apiModel}
            onChange={(e) =>
              setSettings({ ...settings, apiModel: e.target.value })
            }
          />
        </label>
        <label>
          API Key
          <input
            type="password"
            placeholder="sk-..."
            value={settings.apiKey}
            onChange={(e) =>
              setSettings({ ...settings, apiKey: e.target.value })
            }
            autoComplete="off"
          />
        </label>
        <button type="button" onClick={() => void saveApi()}>
          保存 API 配置
        </button>
      </section>

      <section className="panel">
        <h2>术语表</h2>
        <p className="hint">每行一条：原文=译文。会写入翻译提示词。</p>
        <textarea
          rows={6}
          value={glossaryText}
          onChange={(e) => setGlossaryText(e.target.value)}
          placeholder={'BTC=比特币\nOpenAI=OpenAI'}
        />
        <button type="button" onClick={() => void saveGlossary()}>
          保存术语表
        </button>
      </section>

      <section className="panel">
        <h2>缓存管理</h2>
        <p className="hint">
          字幕译文缓存在页面 IndexedDB（容量默认约 200MB，LRU）。Service Worker
          侧统计可能为 0，以实际观看页为准。
        </p>
        <div className="row">
          <span>{cacheLabel}</span>
          <button type="button" onClick={() => void clearCache()}>
            清空缓存
          </button>
        </div>
      </section>

      <section className="panel">
        <h2>候选翻译服务（自行申请，本扩展不绑定）</h2>
        <ul className="hint">
          <li>
            DeepSeek 开放平台：申请 API Key，Base URL 形如
            https://api.deepseek.com/v1，模型如 deepseek-chat
          </li>
          <li>
            OpenAI：https://api.openai.com/v1，模型如 gpt-4o-mini（需可访问该域名）
          </li>
          <li>
            SiliconFlow 等 OpenAI 兼容网关：按其文档填写 Base URL 与模型名
          </li>
        </ul>
        <p className="hint">价格与额度请自行核对这些服务的最新官网信息。</p>
      </section>

      {msg ? <p className="msg">{msg}</p> : null}
    </div>
  );
}
