import { useCallback, useEffect, useState } from 'react';
import {
  EXTENSION_NAME,
  EXTENSION_VERSION,
  PHASE_LABEL,
} from '@/shared/constants';
import type { ExtensionSettings, TranslateChannel } from '@/shared/types';

const empty: ExtensionSettings = {
  enabled: true,
  translateChannel: 'basic',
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
      setCacheLabel(
        `${stats.stats.count} 条 · 约 ${mb} MB（页面 IndexedDB 估算）`,
      );
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function saveChannel(channel: TranslateChannel): Promise<void> {
    const res = await chrome.runtime.sendMessage({
      type: 'SET_SETTINGS',
      payload: { translateChannel: channel },
    });
    if (res?.settings) setSettings(res.settings);
    setMsg(
      channel === 'basic'
        ? '已切换为基础版（无需 API Key）'
        : '已切换为高级设置（需配置 API）',
    );
  }

  async function saveApi(): Promise<void> {
    setMsg('保存中…');
    const res = await chrome.runtime.sendMessage({
      type: 'SET_SETTINGS',
      payload: {
        translateChannel: 'advanced',
        apiBaseUrl: settings.apiBaseUrl.trim(),
        apiModel: settings.apiModel.trim(),
        apiKey: settings.apiKey,
      },
    });
    if (res?.ok) {
      setMsg(
        '已保存到 chrome.storage.local（不是保险箱），并切换为高级设置。若弹出权限请求，请允许访问翻译 API 域名。',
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
    setMsg(
      res?.ok
        ? '术语表已保存（主要在高级设置中生效；基础版无法同等应用）'
        : '术语表保存失败',
    );
    if (res?.settings) setSettings(res.settings);
  }

  async function clearCache(): Promise<void> {
    await chrome.runtime.sendMessage({ type: 'CLEAR_CACHE' });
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
        <h2>翻译渠道</h2>
        <label className="row">
          <span>当前</span>
          <select
            value={settings.translateChannel}
            onChange={(e) =>
              void saveChannel(e.target.value as TranslateChannel)
            }
          >
            <option value="basic">基础版 — Chrome 内置 Translator API</option>
            <option value="advanced">高级设置 — OpenAI 兼容大模型</option>
          </select>
        </label>
        <p className="hint">
          基础版默认无需 Key；需{' '}
          <a
            href="https://developer.chrome.com/docs/ai/translator-api"
            target="_blank"
            rel="noreferrer"
          >
            Chrome 桌面版 138+
          </a>
          。首次可能下载端侧模型。基础版一般不会像大模型那样遵循术语表或视频标题/简介上下文。
        </p>
      </section>

      <section className="panel">
        <h2>高级设置 · API 配置</h2>
        <p className="hint">
          仅在「高级设置」渠道生效。Key 存于 chrome.storage.local（不是保险箱）。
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
          保存并启用高级设置
        </button>
      </section>

      <section className="panel">
        <h2>术语表（高级设置）</h2>
        <p className="hint">每行：原文=译文。写入大模型提示词；基础版不会强制应用。</p>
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
          基础版与高级设置使用不同缓存键，结果不会混用。
        </p>
        <div className="row">
          <span>{cacheLabel}</span>
          <button type="button" onClick={() => void clearCache()}>
            清空缓存
          </button>
        </div>
      </section>

      {msg ? <p className="msg">{msg}</p> : null}
    </div>
  );
}
