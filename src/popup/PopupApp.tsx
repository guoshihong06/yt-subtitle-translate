import {
  EXTENSION_NAME,
  EXTENSION_VERSION,
  PHASE_LABEL,
} from '@/shared/constants';

export function PopupApp() {
  return (
    <div className="popup">
      <header className="popup__header">
        <h1>{EXTENSION_NAME}</h1>
        <span className="badge">{PHASE_LABEL}</span>
      </header>

      <p className="muted">
        v{EXTENSION_VERSION} · 本阶段仅脚手架，尚未获取字幕或翻译。
      </p>

      <section className="card">
        <label className="row">
          <span>启用翻译</span>
          <input type="checkbox" defaultChecked disabled />
        </label>
        <label className="row">
          <span>目标语言</span>
          <select disabled defaultValue="zh-CN">
            <option value="zh-CN">简体中文</option>
          </select>
        </label>
        <label className="row">
          <span>显示模式</span>
          <select disabled defaultValue="zh-only">
            <option value="zh-only">仅中文</option>
            <option value="bilingual">双语</option>
          </select>
        </label>
        <label className="row">
          <span>字幕样式</span>
          <select disabled defaultValue="outline">
            <option value="outline">描边</option>
            <option value="soft-bg">轻底色</option>
            <option value="classic">经典底</option>
          </select>
        </label>
      </section>

      <section className="card status">
        <div className="row">
          <span>状态</span>
          <strong>脚手架就绪（未连接字幕）</strong>
        </div>
        <button
          type="button"
          onClick={() => chrome.runtime.openOptionsPage()}
        >
          打开设置页
        </button>
      </section>
    </div>
  );
}
