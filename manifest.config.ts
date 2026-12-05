import { defineManifest } from '@crxjs/vite-plugin';

export default defineManifest({
  manifest_version: 3,
  name: 'YouTube 字幕翻译',
  description: '将 YouTube 有字幕视频提前批量翻译为简体中文并同步显示（阶段 0 骨架）',
  version: '0.1.0',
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
  permissions: ['storage'],
  host_permissions: [
    'https://www.youtube.com/*',
    'https://youtube.com/*',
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
