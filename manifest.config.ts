import { defineManifest } from '@crxjs/vite-plugin';

export default defineManifest({
  manifest_version: 3,
  name: 'YouTube 字幕翻译',
  description:
    'YouTube 字幕翻译：基础版用浏览器内置 Translator API，高级版用 OpenAI 兼容大模型',
  version: '0.7.0',
  action: {
    default_popup: 'src/popup/index.html',
    default_title: 'YouTube 字幕翻译',
  },
  options_ui: {
    page: 'src/options/index.html',
    open_in_tab: true,
  },
  background: {
    service_worker: 'src/background/index.ts',
    type: 'module',
  },
  permissions: ['storage', 'offscreen'],
  host_permissions: [
    'https://www.youtube.com/*',
    'https://youtube.com/*',
  ],
  optional_host_permissions: [
    'https://*/*',
    'http://127.0.0.1/*',
    'http://localhost/*',
  ],
  content_scripts: [
    {
      matches: [
        'https://www.youtube.com/*',
        'https://youtube.com/*',
      ],
      js: ['src/content/index.ts'],
      run_at: 'document_idle',
    },
    {
      matches: [
        'https://www.youtube.com/*',
        'https://youtube.com/*',
      ],
      js: ['src/inject/index.iife.ts'],
      run_at: 'document_start',
      world: 'MAIN',
    },
  ],
});
