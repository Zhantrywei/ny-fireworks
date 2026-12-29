import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, 'public');

const AUDIO_EXT = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac']);

function listFiles(dir, exts) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isFile() && exts.has(path.extname(e.name).toLowerCase()))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
  } catch {
    return [];
  }
}

// 扫描 public/audio，往里丢文件即可被自动发现（照片改由用户在页面上传，存浏览器 IndexedDB）
function scanAssets() {
  const audio = listFiles(path.join(publicDir, 'audio'), AUDIO_EXT);
  const url = (f) => `./audio/${encodeURIComponent(f)}`;
  const isBgm = (f) => /^bgm/i.test(f);
  const isCrowd = (f) => /^crowd/i.test(f);
  const isLaunch = (f) => !isBgm(f) && !isCrowd(f) && /^launch/i.test(f);
  return {
    bgm: audio.filter(isBgm).map(url),
    // 人群倒计时人声（crowd*）：单独作为同步 BGM 播放，不混进爆炸音效池
    crowd: audio.filter(isCrowd).map(url),
    launches: audio.filter(isLaunch).map(url),
    // 其余音频（如 fireworks*.mp3）都当作爆炸音效
    booms: audio.filter((f) => !isBgm(f) && !isCrowd(f) && !isLaunch(f)).map(url),
  };
}

const VIRTUAL_ID = 'virtual:assets';
const RESOLVED_ID = '\0' + VIRTUAL_ID;

function assetsPlugin() {
  const dirs = [path.join(publicDir, 'audio')];
  return {
    name: 'ny-fireworks-assets',
    resolveId(id) {
      if (id === VIRTUAL_ID) return RESOLVED_ID;
    },
    load(id) {
      if (id === RESOLVED_ID) return `export default ${JSON.stringify(scanAssets())};`;
    },
    configureServer(server) {
      for (const d of dirs) {
        fs.mkdirSync(d, { recursive: true });
        server.watcher.add(d);
      }
      const refresh = (file) => {
        const dir = path.dirname(path.resolve(file));
        if (!dirs.some((d) => path.resolve(d) === dir)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED_ID);
        if (mod) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('add', refresh).on('unlink', refresh).on('change', refresh);
    },
  };
}

function umamiPlugin({ src = '', websiteId = '' }) {
  return {
    name: 'ny-fireworks-umami',
    transformIndexHtml(html) {
      if (!src || !websiteId) return html;
      return html.replace(
        '<!-- umami-analytics -->',
        `<script defer src="${src}" data-website-id="${websiteId}"></script>`,
      );
    },
  };
}

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, root, '');
  const umami =
    command === 'build'
      ? {
          src: env.UMAMI_BUILD_SRC || '/script.js',
          websiteId: env.UMAMI_BUILD_WEBSITE_ID || '87b34b5e-84a2-45e7-9ef0-2f27696c5f4a',
        }
      : {
          src: env.UMAMI_DEV_SRC || '',
          websiteId: env.UMAMI_DEV_WEBSITE_ID || '',
        };
  return {
    // 构建产物使用相对路径，同一份 dist 可同时部署在域名根路径和 GitHub Pages 项目子路径
    base: command === 'build' ? './' : '/',
    plugins: [assetsPlugin(), umamiPlugin(umami)],
    server: { port: 5173, host: '0.0.0.0' },
  };
});
