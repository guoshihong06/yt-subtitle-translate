import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EXTENSION_NAME,
  EXTENSION_VERSION,
} from '@/shared/constants';
import type { ExtensionSettings, TranslateChannel } from '@/shared/types';
import {
  buildApiOriginPermission,
  optionsStatusClassName,
  optionsStatusRole,
  type OptionsStatus,
  type OptionsStatusKind,
} from './optionsFeedback';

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
  const [status, setStatus] = useState<OptionsStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const inlineStatusRef = useRef<HTMLDivElement | null>(null);

  const publish = useCallback((kind: OptionsStatusKind, text: string) => {
    setStatus({ kind, text });
    queueMicrotask(() => {
      inlineStatusRef.current?.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth',
      });
    });
  }, []);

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

  /**
   * Must not await anything before permissions.request — awaiting contains()
   * drops the user gesture and Chrome silently refuses the dialog.
   * request() itself returns true immediately when already granted.
   */
  function requestApiOrigin(apiBaseUrl: string): Promise<boolean> {
    const built = buildApiOriginPermission(apiBaseUrl);
    if (!built.ok) {
      publish('error', built.error);
      return Promise.resolve(false);
    }
    try {
      return chrome.permissions
        .request({ origins: built.origins })
        .then((granted) => {
          if (!granted) {
            publish(
              'error',
              '未获得 API 域名访问权限，请允许访问后再保存。未保存为可用状态。',
            );
            return false;
          }
          return true;
        })
        .catch((err: unknown) => {
          publish(
            'error',
            err instanceof Error
              ? `申请权限失败：${err.message}`
              : '申请 API 域名权限失败',
          );
          return false;
        });
    } catch (err) {
      publish(
        'error',
        err instanceof Error
          ? `申请权限失败：${err.message}`
          : '申请 API 域名权限失败',
      );
      return Promise.resolve(false);
    }
  }

  async function saveChannel(channel: TranslateChannel): Promise<void> {
    try {
      const res = await chrome.runtime.sendMessage({
        type: 'SET_SETTINGS',
        payload: { translateChannel: channel },
      });
      if (res?.settings) setSettings(res.settings);
      publish(
        'success',
        channel === 'basic'
          ? '已切换为基础版（无需 API Key）'
          : '已切换为高级设置（需配置 API）',
      );
    } catch (err) {
      publish(
        'error',
        err instanceof Error ? err.message : '切换渠道失败',
      );
    }
  }

  async function saveApi(): Promise<void> {
    const apiBaseUrl = settings.apiBaseUrl.trim();
    const apiModel = settings.apiModel.trim();
    const apiKey = settings.apiKey;
    if (!apiBaseUrl || !apiModel || !apiKey.trim()) {
      publish('error', '请填写 API Base URL、模型和 API Key');
      return;
    }

    setSaving(true);
    publish('info', '保存中…');
    try {
      // First await in this click path MUST be permissions.request.
      const permitted = await requestApiOrigin(apiBaseUrl);
      if (!permitted) return;

      const res = await chrome.runtime.sendMessage({
        type: 'SET_SETTINGS',
        payload: {
          translateChannel: 'advanced',
          apiBaseUrl,
          apiModel,
          apiKey,
        },
      });
      if (res?.ok) {
        if (res.settings) setSettings(res.settings);
        if (res.apiPermissionOk === false) {
          publish(
            'error',
            '设置已写入，但扩展仍缺少该 API 域名权限。请再次点击保存并在弹窗中允许访问。',
          );
        } else {
          publish(
            'success',
            '已保存并启用高级设置。地址可填 https://你的域名 或 …/v1；扩展会自动补全 /v1/chat/completions。',
          );
        }
      } else {
        publish('error', res?.error ?? '保存失败');
      }
    } catch (err) {
      publish(
        'error',
        err instanceof Error ? `保存失败：${err.message}` : '保存失败',
      );
    } finally {
      setSaving(false);
    }
  }

  async function testApi(): Promise<void> {
    const apiBaseUrl = settings.apiBaseUrl.trim();
    const apiModel = settings.apiModel.trim();
    const apiKey = settings.apiKey;
    if (!apiBaseUrl || !apiModel || !apiKey.trim()) {
      publish('error', '请先填写 API Base URL、模型和 API Key');
      return;
    }

    setTesting(true);
    publish('info', '测试连接中…');
    try {
      const permitted = await requestApiOrigin(apiBaseUrl);
      if (!permitted) return;
      const res = await chrome.runtime.sendMessage({
        type: 'TEST_API',
        payload: { apiBaseUrl, apiModel, apiKey },
      });
      if (res?.ok) {
        publish('success', res.detail ?? '连接成功');
      } else {
        publish('error', res?.error ?? '测试失败');
      }
    } catch (err) {
      publish(
        'error',
        err instanceof Error ? `测试失败：${err.message}` : '测试失败',
      );
    } finally {
      setTesting(false);
    }
  }

  async function saveGlossary(): Promise<void> {
    try {
      const glossary = textToGlossary(glossaryText);
      const res = await chrome.runtime.sendMessage({
        type: 'SET_SETTINGS',
        payload: { glossary },
      });
      if (res?.ok) {
        publish(
          'success',
          '术语表已保存（主要在高级设置中生效；基础版无法同等应用）',
        );
      } else {
        publish('error', '术语表保存失败');
      }
      if (res?.settings) setSettings(res.settings);
    } catch (err) {
      publish(
        'error',
        err instanceof Error ? err.message : '术语表保存失败',
      );
    }
  }

  async function clearCache(): Promise<void> {
    try {
      await chrome.runtime.sendMessage({ type: 'CLEAR_CACHE' });
      publish('success', '已请求清空缓存');
      await refresh();
    } catch (err) {
      publish(
        'error',
        err instanceof Error ? err.message : '清空缓存失败',
      );
    }
  }

  return (
    <div className="options">
      {status ? (
        <div className="options__status-banner" aria-live="polite">
          <p
            className={optionsStatusClassName(status.kind)}
            role={optionsStatusRole(status.kind)}
          >
            {status.text}
          </p>
        </div>
      ) : null}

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
            Base URL 可填站点根地址或带 /v1 的地址；不要填成普通网页首页。保存时会申请该域名的访问权限。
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
            disabled={saving || testing}
            onClick={() => void saveApi()}
          >
            {saving ? '保存中…' : '保存并启用高级设置'}
          </button>
          <button
            type="button"
            className="ytst-btn ytst-btn--secondary"
            disabled={saving || testing}
            onClick={() => void testApi()}
          >
            {testing ? '测试中…' : '测试连接'}
          </button>
        </div>
        <div ref={inlineStatusRef} className="options__inline-status">
          {status ? (
            <p
              className={optionsStatusClassName(status.kind)}
              role={optionsStatusRole(status.kind)}
            >
              {status.text}
            </p>
          ) : null}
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
    </div>
  );
}
