import {
  EXTENSION_NAME,
  EXTENSION_VERSION,
  PHASE_LABEL,
} from '@/shared/constants';

export function OptionsApp() {
  return (
    <div className="options">
      <header>
        <h1>
          {EXTENSION_NAME} · 设置
          <span className="badge">{PHASE_LABEL}</span>
        </h1>
        <p className="muted">
          v{EXTENSION_VERSION}。以下区块仅为界面占位，阶段 0 不会保存或发起任何请求。
        </p>
      </header>

      <section className="panel">
        <h2>API 配置</h2>
        <p className="hint">
          密钥将保存在 chrome.storage.local（不是保险箱）。请勿把真实 Key 写进源码或提交到 Git。
        </p>
        <label>
          API Base URL
          <input
            type="url"
            placeholder="https://api.example.com/v1"
            disabled
          />
        </label>
        <label>
          模型
          <input type="text" placeholder="model-name" disabled />
        </label>
        <label>
          API Key
          <input type="password" placeholder="不会在阶段 0 保存" disabled />
        </label>
        <button type="button" disabled>
          保存（未实现）
        </button>
      </section>

      <section className="panel">
        <h2>术语表</h2>
        <p className="hint">固定专有名词译法（阶段 4）。</p>
        <textarea
          rows={4}
          placeholder={'BTC=比特币\nOpenAI=OpenAI'}
          disabled
        />
      </section>

      <section className="panel">
        <h2>缓存管理</h2>
        <p className="hint">IndexedDB 字幕/译文缓存（阶段 3+）。</p>
        <div className="row">
          <span>占用：—（未实现）</span>
          <button type="button" disabled>
            清空缓存
          </button>
        </div>
      </section>
    </div>
  );
}
