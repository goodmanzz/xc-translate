import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'xc-translate',
    description: '极简网页双语对照翻译插件',
    version: '0.1.0',
    host_permissions: ['https://translate.googleapis.com/*'],
  },
});
