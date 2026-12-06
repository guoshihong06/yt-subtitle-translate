import { defineManifest } from '@crxjs/vite-plugin';
import { YOUTUBE_URL_PATTERNS } from './src/shared/constants';

export default defineManifest({
  manifest_version: 3,
  name: 'YouTube 字幕翻译',
  description:
    'YouTube 字幕翻译：基础版用浏览器内置 Translator API，高级版用 OpenAI 兼容大模型',
  version: '0.7.8',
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
  permissions: ['storage', 'offscreen', 'scripting'],
  host_permissions: [...YOUTUBE_URL_PATTERNS],
  optional_host_permissions: [
    'https://*/*',
    'http://127.0.0.1/*',
    'http://localhost/*',
  ],
  content_scripts: [
    {
      matches: YOUTUBE_URL_PATTERNS,
      js: ['src/content/index.ts'],
      run_at: 'document_idle',
    },
    {
      matches: YOUTUBE_URL_PATTERNS,
      js: ['src/inject/index.iife.ts'],
      run_at: 'document_start',
      world: 'MAIN',
    },
  ],
});
