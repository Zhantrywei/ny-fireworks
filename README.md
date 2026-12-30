# 2027 跨年烟花秀

一个基于 Three.js 的跨年主题互动烟花秀网页：上传自己的照片和背景音乐，即可生成一场约 60 秒的海上烟花演出，并支持全屏录制导出视频。照片与音乐只保存在当前浏览器的 IndexedDB 中，不会上传到服务器。

> 在线演示：[https://ny2027.ztrycode.top/](https://ny2027.ztrycode.top/)
> 该地址为临时展示站点，可能不定期下线，仅用于展示当前代码效果。
> GitHub Pages 演示：[https://zhantrywei.github.io/ny-fireworks/](https://zhantrywei.github.io/ny-fireworks/)

## 文档

- [架构说明](./ARCHITECTURE.md)：架构定位、依赖规则、设计模式与阅读路径。
- [需求文档](./docs/requirements.md)：角色与场景、功能需求、非功能约束与验收场景。
- [技术方案](./docs/technical-design.md)：技术栈、功能优先分层架构、核心流程、兼容性与响应式、测试方案。

## 功能特性

- 完整演出流程：倒计时 `3 / 2 / 1` → 文字烟花「2027 / 新年快乐」→ 三只小羊 → 终章照片 → 收尾齐放 → 文字烟花「2027 / 皆得所愿」→ 重播与「照片与音乐设置」入口。
- 3D 场景：夜空与低云、远山剪影、山脚城市灯火、跨海大桥、海面与烟花倒影，配合 UnrealBloom 辉光。
- 照片自定义：最多 20 张、单张不超过 10MB；自动摆正 EXIF 方向、压缩展示图与缩略图；支持拖拽调整终章出场顺序。
- 自适应终章：按照片张数和 BGM 时长自动排布照片与补位烟花，奇数末张或单张照片居中展示，整场尽量控制在 60 秒内并提前于 BGM 结束。
- 音乐与节拍：内置 BGM、倒计时人声与升空/爆炸音效；可上传自定义 BGM（可搭配对应 `beats.json` 精确卡点，不传则默认沿用内置节拍），自定义 BGM 音量支持 0%–300%。
- 横竖屏布局：根据屏幕方向自动使用 16:9 横屏或 9:16 竖屏舞台，并同步调整文字、照片和小羊的位置。
- 录屏导出：支持横屏 16:9、竖屏 9:16、旋转横屏 9:16 三种方向，标准 1080p / 2K 两档画质；在 URL 中附加 `?rec4k=1` 可额外开启各方向的 4K 档位；录制结束自动下载。
- 页面生命周期处理：普通演出切到后台时冻结音频时钟，回前台继续播放；录屏前提示保持前台，录制中切到后台会取消本次录制并丢弃已录内容。
- 匿名统计：通过 Umami 记录页面访问与录屏流程事件，不包含照片、音频、文件名等个人媒体信息。

## 技术栈

- [Three.js](https://threejs.org/) `^0.181`（WebGL 渲染与后期辉光）
- [Vite](https://vite.dev/) `^7.2`（开发服务器与构建）
- 原生 JavaScript / CSS
- WebAudio、Canvas 2D、MediaRecorder、IndexedDB
- Node 内置 `node:test`（零依赖单元测试与集成测试）

## 快速开始

环境要求：Node.js `^20.19.0` 或 `>=22.12.0`（Vite 7 要求）。

```bash
npm install
npm run dev
```

开发服务器默认运行在 `http://localhost:5173/`。

```bash
npm test
```

运行领域单元测试与应用层集成测试（`tests/unit`、`tests/integration`，共 81 个用例）。

```bash
npm run build
npm run preview
```

生产构建输出到 `dist/`，可直接作为静态站点部署。

如需在本地开发时启用 Umami 测试统计，复制 `.env.example` 为 `.env.development.local`，填入开发环境的脚本地址与 website-id；不配置时开发环境不会注入统计脚本，不影响运行。

## 使用说明

### 照片与音乐

1. 打开页面后点击「照片与音乐设置」。
2. 上传至少 1 张照片（最多 20 张，单张不超过 10MB），可拖动缩略图调整终章出场顺序。
3. 可选上传自定义 BGM 和对应的 `beats.json`：
   - BGM 不超过 50MB，时长至少 55 秒。
   - 只上传 BGM 时会默认沿用内置节拍（超出 BGM 时长的拍点自动截掉），可直接启用并开始；之后可随时补传 `beats.json` 覆盖当前自定义 BGM 的节拍。
   - 只上传 `beats.json` 时需再补传 BGM 才会启用自定义音乐，期间会提示补传并阻止开始。
   - 点击「上传 beats.json」旁的 `i` 按钮可查看格式说明和 AI 提取节拍提示词。
4. 「恢复内置」可清除自定义音乐并回到内置 BGM 与内置节拍。

`beats.json` 基本格式：

```json
{
  "bpm": 120,
  "duration_sec": 60.0,
  "beats_sec": [0.5, 1.0, 1.5, 2.0],
  "strong_beats_sec": [0.5, 2.5]
}
```

- `beats_sec` 必填，单位为秒，从 BGM 开头计时，最多 2000 个。
- `strong_beats_sec` 可选，需与拍点对应；未提供时默认每 4 拍取 1 个强拍。
- `bpm`、`duration_sec` 可选；`bpm` 缺失时按拍点间隔估算。

### 录屏

点击「点击开始」后可选择直接播放或开始录屏。默认弹窗提供每种方向的 1080p / 2K 两档画质；在 URL 后附加 `?rec4k=1` 后，会额外显示 4K 档位（30fps、40 Mbps）。

| 方向 | 画质档位 | 输出 | 帧率 | 视频码率 | 渲染方式 |
| --- | --- | --- | --- | --- | --- |
| 横屏 16:9 | 1080p 超采样 | 1920×1080 | 60fps | 16 Mbps | 舞台 2x（3840×2160）缩到 1080p |
| 横屏 16:9 | 2K | 2560×1440 | 60fps | 24 Mbps | 原生渲染 |
| 横屏 16:9 | 4K（`?rec4k=1`） | 3840×2160 | 30fps | 40 Mbps | 原生渲染 |
| 竖屏 9:16 | 1080p | 1080×1920 | 30fps | 12 Mbps | 原生渲染 |
| 竖屏 9:16 | 2K | 1440×2560 | 30fps | 20 Mbps | 原生渲染 |
| 竖屏 9:16 | 4K（`?rec4k=1`） | 2160×3840 | 30fps | 40 Mbps | 原生渲染 |
| 旋转横屏 9:16 | 1080p | 1080×1920 | 30fps | 12 Mbps | 横屏舞台 2x 超采样后旋转输出 |
| 旋转横屏 9:16 | 2K | 1440×2560 | 30fps | 20 Mbps | 横屏舞台原生渲染后旋转输出 |
| 旋转横屏 9:16 | 4K（`?rec4k=1`） | 2160×3840 | 30fps | 40 Mbps | 横屏舞台原生渲染后旋转输出 |

- 点击「开始录屏」后会尝试进入全屏，并使用 `canvas.captureStream` + WebAudio `MediaStreamDestination` + `MediaRecorder` 录制画面与声音。
- 容器优先使用 MP4（H.264 + AAC），浏览器不支持时自动回退 WebM。
- 「旋转横屏 9:16」开头会播放 `public/videos/rotate90.mp4` 旋转引导，再叠化到顺时针旋转后的横屏演出。
- 录制结尾会渐暗到黑屏，出现「再看一次」时自动停止并下载 `2027跨年烟花秀.mp4`（或 `.webm`）。
- 录屏期间请保持页面在前台。若录制中切到后台，本次录屏会被取消，不会保存不完整视频，回到前台后会提示重新开始。

### 页面后台行为

- 正常演出中切到后台：暂停 AudioContext，冻结 BGM/人声/音效与演出时间轴；回到前台后恢复播放。
- 录制准备阶段切到后台：中止准备流程，不开始录制，保留录屏弹窗以便重试。
- 录屏中切到后台：取消本次录制并丢弃已录数据，清空演出并回到重播入口；回到前台后会提示本次录屏已取消。

## 素材与隐私约定

- 用户的照片、自定义 BGM、`beats.json` 和音量设置全部存储在浏览器 IndexedDB 数据库 `ny-fireworks` 中，不会上传服务器。
- **不要把个人照片提交到 Git 仓库。** `.gitignore` 已忽略 `public/photos/*`，仓库只保留 `public/photos/.gitkeep`。
- `public/audio/` 下的音频会被自动扫描并分类：
  - `bgm*`：内置背景音乐（只取排序后的第一个）
  - `crowd*`：倒计时人声（只取第一个）
  - `launch*`：升空音效
  - 其余音频：爆炸音效
- 默认内置节拍文件为 `src/beats.json`。
- `public/videos/rotate90.mp4` 为旋转横屏录制的开头引导视频。
- 缺少内置音频时会自动降级：BGM 静音，升空/爆炸使用合成音效。
- `dist/` 为构建产物，已被 `.gitignore` 忽略，不需要提交。

## 项目结构

代码按业务功能组织（`features/*`），每个功能内部区分领域规则、应用编排、基础设施适配与界面；`src/config` 按关注点拆分，`src/bootstrap.js` 是唯一的组合根。

```text
ny-fireworks/
├─ docs/                         # 需求文档与技术方案
├─ .github/workflows/            # GitHub Actions 构建并发布 GitHub Pages
├─ index.html                    # 页面结构与各弹窗
├─ vite.config.js                # 音频扫描虚拟模块、Umami 按环境注入
├─ .env.example                  # 本地统计环境变量模板
├─ public/
│  ├─ audio/                     # 内置 BGM、人群人声、音效
│  ├─ photos/                    # 仅保留 .gitkeep，忽略个人照片
│  └─ videos/rotate90.mp4        # 旋转横屏录制引导视频
├─ tests/
│  ├─ unit/                      # 领域纯函数与状态机单测
│  └─ integration/               # 应用层集成测试（测试替身）
└─ src/
   ├─ main.js                    # 极简入口，导入 bootstrap
   ├─ bootstrap.js               # 组合根：创建适配器/用例/控制器并绑定事件
   ├─ style.css                  # 页面样式与响应式布局
   ├─ beats.json                 # 内置节拍
   ├─ config/
   │  ├─ show.js                 # 时间轴、主题、照片排期、节拍烟花、BGM 参数
   │  ├─ layout.js               # 横竖屏舞台布局与照片卡片样式
   │  ├─ media.js                # 照片/BGM/节拍限制
   │  └─ recording.js            # 9 档录制参数、渐暗、旋转引导与 MIME 优先级
   ├─ shared/
   │  ├─ analytics.js            # Umami 匿名事件安全封装
   │  ├─ toast.js                # Toast 提示与结束页抬升
   │  ├─ replayActions.js        # 重播/设置入口显隐
   │  └─ audio/AudioManager.js   # WebAudio 混音、BGM 时钟、后台暂停、录制音轨
   └─ features/
      ├─ show/
      │  ├─ domain/              # 终章排期、节拍计划、主题选择、点阵壳
      │  └─ application/         # showController 演出流程、showPatterns
      ├─ media/
      │  ├─ domain/              # 照片规则、BGM/节拍校验、错误文案、开始状态
      │  ├─ application/         # mediaLibrary 媒体库用例
      │  ├─ infrastructure/      # IndexedDB 仓储、照片 EXIF/压缩处理
      │  └─ ui/                  # 设置弹窗、照片拖拽排序、节拍帮助
      ├─ recording/
      │  ├─ domain/              # 档位映射/4K 开关、录制会话状态机
      │  ├─ application/         # recordingController、visibilityCoordinator
      │  ├─ infrastructure/      # CanvasRecorder、StageCompositor
      │  └─ ui/                  # 录屏确认弹窗、旋转引导视频
      └─ stage/
         ├─ ThreeStage.js        # Three.js 舞台、布局与像素尺寸
         └─ render/              # 场景 world、点阵 patterns、fireworks/*
```

## 统计与部署

### 前端统计注入

`vite.config.js` 通过 `loadEnv` 读取 Umami 配置并注入统计脚本：

- 开发环境（`vite`）：从 `.env.development.local` 读取 `UMAMI_DEV_SRC` 与 `UMAMI_DEV_WEBSITE_ID`；未配置时不注入统计脚本。
- 构建环境（`vite build`）：默认使用同源 `/script.js` 与线上 website-id，可用 `UMAMI_BUILD_SRC`、`UMAMI_BUILD_WEBSITE_ID` 覆盖。
- `.env*.local` 已被 `.gitignore` 忽略，请勿把真实开发服务器地址、端口或账号信息提交到仓库。

当前上报事件：

| 事件 | 触发时机 | 参数 |
| --- | --- | --- |
| 页面访问 | Umami 脚本自动上报 | - |
| `record_ask_open` | 打开录屏弹窗 | `entry: start \| replay` |
| `record_start` | 开始录制成功 | `orientation`、`quality`，旋转横屏额外含 `hint_ok` |
| `record_saved` | 录制文件保存成功 | 同上 |
| `record_failed` | 录制启动失败、未录到数据或切后台中断 | 同上，另含 `reason: start_failed \| no_data \| interrupted` |

统计脚本加载失败或未配置代理时，前端 `trackEvent` 会安全跳过，不影响页面功能。

### 静态部署与 Nginx 代理

将 `npm run build` 生成的 `dist/` 部署为静态站点（建议使用 HTTPS）。生产页面使用同源 `/script.js` 和 `/api/send`，需要在站点 Nginx 中把这两个路径反向代理到 Umami 服务：

```nginx
server {
    listen 443 ssl http2;
    server_name example.com;

    root /var/www/ny-fireworks;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location = /script.js {
        proxy_pass https://umami.example.com/script.js;
        proxy_set_header Host umami.example.com;
        proxy_ssl_server_name on;
    }

    location = /api/send {
        proxy_pass https://umami.example.com/api/send;
        proxy_set_header Host umami.example.com;
        proxy_ssl_server_name on;
        add_header Cache-Control "no-store";
    }
}
```

- 将 `umami.example.com` 替换为实际的 Umami 访问地址；如果静态站与 Umami 在同一域名下，可省略代理。
- `/script.js` 可以缓存，`/api/send` 不应缓存。
- 避免使用 HTTP 统计脚本导致 HTTPS 页面出现 Mixed Content。
- Umami 后台账号、数据库端口、服务器地址与备案信息属于运维信息，不要写入仓库。

### GitHub Pages 部署（可选演示站）

仓库内置 `.github/workflows/deploy-pages.yml`，推送到 `main` 或手动触发 workflow 时会自动执行 `npm test`、`npm run build` 并将 `dist/` 发布到 GitHub Pages。首次启用需在仓库 Settings → Pages 中将 Source 设为 GitHub Actions，完成后可通过 [https://zhantrywei.github.io/ny-fireworks/](https://zhantrywei.github.io/ny-fireworks/) 访问。

- 生产构建使用相对资源路径（`base: './'`、`./audio/...`、`./videos/...`），同一份 `dist/` 可同时部署到自定义域名根路径和 GitHub Pages 项目子路径。
- 同时保留自定义域名 Nginx 站点与 GitHub Pages 时，两处站点独立运行；浏览器 IndexedDB 按域名隔离，照片和音乐设置不会互通。
- GitHub Pages 没有自定义域名站点的同源 `/script.js`、`/api/send` 代理，统计脚本会安全降级（404 不影响功能）。如确需在 Pages 启用统计，可在仓库 Settings → Variables 配置 `UMAMI_BUILD_SRC` 与 `UMAMI_BUILD_WEBSITE_ID`（workflow 已透传，需使用 HTTPS 地址）。

## 浏览器兼容与已知限制

- 建议使用较新的桌面版 Chrome / Edge；移动端建议在真实设备上验证录屏效果。
- 依赖 WebGL、WebAudio、IndexedDB、`MediaRecorder` 与 `canvas.captureStream`；不支持 MP4 录制时会回退为 WebM。
- 音频播放和全屏录制需要用户点击手势触发。
- 自定义 BGM 必须至少 55 秒；不上传 `beats.json` 时默认沿用内置节拍（按 BGM 时长截取），上传对应的 `beats.json` 可让烟花节奏精确对齐。
- 4K 档位默认隐藏，仅在 URL 带 `?rec4k=1` 时开放，文件体积与编码压力较大。
- 所有用户媒体只保存在当前浏览器中，不会跨设备同步；清理浏览器站点数据会删除已上传的照片与音乐。

## 开发提示

- 调整演出时间轴、主题配色、照片排期、横竖屏布局、媒体限制或录屏档位，修改 `src/config/` 下对应模块（`show.js`、`layout.js`、`media.js`、`recording.js`）。
- 业务规则优先放在 `src/features/*/domain/`，保持纯函数、无 DOM/Three.js/WebAudio 依赖；修改后运行 `npm test`。新增用例放入 `tests/unit` 或 `tests/integration`。
- 新增或替换内置音频只需放入 `public/audio/` 并按命名约定命名，开发服务器会自动刷新。
- 修改统计配置：开发环境编辑本地 `.env.development.local`（格式参考 `.env.example`）；生产环境如需覆盖默认值，可设置 `UMAMI_BUILD_SRC` 与 `UMAMI_BUILD_WEBSITE_ID`。
