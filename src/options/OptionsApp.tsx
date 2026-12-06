import { useCallback, useEffect, useState } from 'react';
import {
  EXTENSION_NAME,
  EXTENSION_VERSION,
} from '@/shared/constants';
import type { ExtensionSettings, TranslateChannel } from '@/shared/types';

const empty: ExtensionSettings = {
  enabled: true,
  pageBilingualEnabled: false,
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
      <header className="options__header">
        <div className="ytst-row" style={{ justifyContent: 'space-between' }}>
          <h1>{EXTENSION_NAME}</h1>
          <span className="ytst-version">v{EXTENSION_VERSION}</span>
        </div>
        <p className="options__lede">
          配置翻译渠道、大模型 API 与术语表。支持 YouTube 字幕与网页双语对照。基础版开箱即用；高级设置适合需要术语一致性或自定义模型的场景。
        </p>
      </header>

      <section className="ytst-section">
        <div className="ytst-section-head">
          <h2>翻译渠道</h2>
          <p className="ytst-hint">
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
        </div>
        <label className="ytst-field">
          <span>当前渠道</span>
          <select
            className="ytst-select"
            value={settings.translateChannel}
            onChange={(e) =>
              void saveChannel(e.target.value as TranslateChannel)
            }
          >
            <option value="basic">基础版 — Chrome 内置 Translator API</option>
            <option value="advanced">高级设置 — OpenAI 兼容大模型</option>
          </select>
        </label>
      </section>

      <section className="ytst-section">
        <div className="ytst-section-head">
          <h2>高级设置 · API 配置</h2>
          <p className="ytst-hint">
            仅在「高级设置」渠道生效。Key 存于 chrome.storage.local（不是保险箱）。
          </p>
        </div>
        <label className="ytst-field">
          <span>API Base URL</span>
          <input
            className="ytst-input"
            type="url"
            placeholder="https://api.deepseek.com/v1"
            value={settings.apiBaseUrl}
            onChange={(e) =>
              setSettings({ ...settings, apiBaseUrl: e.target.value })
            }
          />
        </label>
        <label className="ytst-field">
          <span>模型</span>
          <input
            className="ytst-input"
            type="text"
            placeholder="deepseek-chat"
            value={settings.apiModel}
            onChange={(e) =>
              setSettings({ ...settings, apiModel: e.target.value })
            }
          />
        </label>
        <label className="ytst-field">
          <span>API Key</span>
          <input
            className="ytst-input"
            type="password"
            placeholder="sk-..."
            value={settings.apiKey}
            onChange={(e) =>
              setSettings({ ...settings, apiKey: e.target.value })
            }
            autoComplete="off"
          />
        </label>
        <div className="ytst-actions">
          <button
            type="button"
            className="ytst-btn ytst-btn--primary"
            onClick={() => void saveApi()}
          >
            保存并启用高级设置
          </button>
        </div>
      </section>

      <section className="ytst-section">
        <div className="ytst-section-head">
          <h2>术语表</h2>
          <p className="ytst-hint">
            每行：原文=译文。写入大模型提示词；基础版不会强制应用。
          </p>
        </div>
        <textarea
          className="ytst-textarea"
          rows={6}
          value={glossaryText}
          onChange={(e) => setGlossaryText(e.target.value)}
          placeholder={'BTC=比特币\nOpenAI=OpenAI'}
        />
        <div className="ytst-actions">
          <button
            type="button"
            className="ytst-btn ytst-btn--primary"
            onClick={() => void saveGlossary()}
          >
            保存术语表
          </button>
        </div>
      </section>


      <section className="ytst-section">
        <div className="ytst-section-head">
          <h2>网页双语对照</h2>
          <p className="ytst-hint">
            在弹窗中开关。开启后会按需申请网站权限；原文保留，译文显示在段落下方。YouTube 观看页不启用网页双语，避免与字幕叠加冲突。不包含 PDF、漫画 OCR、Netflix 等。
          </p>
        </div>
      </section>
      <section className="ytst-section">
        <div className="ytst-section-head">
          <h2>缓存管理</h2>
          <p className="ytst-hint">
            基础版与高级设置使用不同缓存键，结果不会混用。
          </p>
        </div>
        <div className="ytst-row-between">
          <span className="ytst-cache-label">{cacheLabel}</span>
          <button
            type="button"
            className="ytst-btn ytst-btn--secondary"
            onClick={() => void clearCache()}
          >
            清空缓存
          </button>
        </div>
      </section>

      {msg ? <p className="ytst-toast" role="status">{msg}</p> : null}
    </div>
  );
}
