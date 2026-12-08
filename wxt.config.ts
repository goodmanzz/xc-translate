import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'xc-translate',
    description: '极简网页双语对照翻译插件',
    version: '0.1.0',
    permissions: ['storage', 'activeTab'],
    host_permissions: ['<all_urls>'],
    commands: {
      'toggle-translate': {
        suggested_key: {
          default: 'Alt+T',
        },
        description: '切换当前页双语翻译 / 还原',
      },
    },
  },
});
