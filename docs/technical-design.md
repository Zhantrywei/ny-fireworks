# 2027 跨年烟花秀 · 技术方案

| 项目 | 内容 |
| --- | --- |
| 文档版本 | v2.0 |
| 更新日期 | 2026-12-29 |
| 文档状态 | 当前实现基线（功能优先轻量 DDD / 六边形架构） |
| 关联文档 | [需求文档](./requirements.md)、[README](../README.md) |

## 1. 文档目的与范围

本文档描述「2027 跨年烟花秀」当前已落地的技术架构、目录与模块职责、核心业务规则、渲染/音频/录制管线、兼容性与响应式、测试体系与部署要点。

项目保持纯静态前端与零额外运行时依赖：原生 ES Modules + Three.js + Vite；仓库内自动化测试仅使用 Node 内置 `node:test`。

## 2. 设计目标与约束

| 编号 | 目标/约束 | 说明 |
| --- | --- | --- |
| G-01 | 纯静态前端 | 无业务后端；构建产物由 Nginx 等静态服务器托管。 |
| G-02 | 轻量依赖 | 运行时只依赖 `three`；开发期只依赖 `vite`；测试使用 Node 内置模块，零新增依赖。 |
| G-03 | 本地隐私 | 照片、BGM、节拍与设置全部存于浏览器 IndexedDB；统计只上报枚举值事件。 |
| G-04 | 可降级 | 音频缺失、全屏失败、录屏不支持、统计失败、旋转引导失败均不得阻断核心演出。 |
| G-05 | 横竖屏与录制一致 | 横屏 16:9、竖屏 9:16、旋转横屏 9:16 都有确定布局与像素尺寸。 |
| G-06 | 可测试 | 排期、节拍、校验、档位映射、录制状态机等规则脱离 DOM/Three.js/WebAudio，可在 Node 中直接测试。 |
| G-07 | 行为保持 | 重构与演进不改变用户可见流程、统计事件语义与隐私边界。 |

## 3. 技术栈

### 3.1 运行时与构建

| 分类 | 技术 | 版本 | 用途与关键点 |
| --- | --- | --- | --- |
| 渲染 | [Three.js](https://threejs.org/) | `^0.181` | `WebGLRenderer`、`Scene`、`EffectComposer`、`RenderPass`、`UnrealBloomPass`、`OutputPass`；`NeutralToneMapping`。 |
| 构建/开发 | [Vite](https://vite.dev/) | `^7.2` | 开发服务器、ES 模块构建、`loadEnv` 环境变量、`transformIndexHtml` 注入统计脚本、虚拟素材模块。 |
| 语言 | 原生 JavaScript（ES Modules） | ESM | 不使用 TypeScript 或 UI 框架；模块契约通过命名与工厂参数表达。 |
| 样式 | 原生 CSS | - | `src/style.css` 负责舞台适配、弹窗、响应式断点与安全区。 |
| Node.js | Node.js | `^20.19.0` 或 `>=22.12.0` | Vite 7 运行要求；`node:test` 用于自动化测试。 |

### 3.2 浏览器平台能力

| 能力 | API | 使用位置 |
| --- | --- | --- |
| 3D 渲染 | WebGL2（Three.js `WebGLRenderer`） | `src/features/stage/ThreeStage.js`、`render/*` |
| 音频混音与录制音轨 | WebAudio：`AudioContext`、`GainNode`、`DynamicsCompressorNode`、`MediaStreamDestination` | `src/shared/audio/AudioManager.js` |
| 音频解码 | `AudioContext.decodeAudioData` | 自定义 BGM 校验与加载 |
| 本地持久化 | IndexedDB（数据库 `ny-fireworks` v2） | `src/features/media/infrastructure/mediaRepository.js` |
| 图片处理 | `createImageBitmap`（`imageOrientation:'from-image'`）或 `<img>` 回退、Canvas 2D 缩放、`canvas.toBlob` | `src/features/media/infrastructure/photoProcessor.js` |
| 画面合成 | Canvas 2D（WebGL 帧 + DOM 照片卡片 → 合成画布） | `src/features/recording/infrastructure/StageCompositor.js` |
| 录屏 | `HTMLCanvasElement.captureStream`、`MediaRecorder`、`Blob`、`URL.createObjectURL` | `src/features/recording/infrastructure/CanvasRecorder.js` |
| 全屏 | Fullscreen API | `recordingController.js` |
| 页面生命周期 | `document.visibilitychange` / `document.visibilityState` | `visibilityCoordinator.js` |
| 剪贴板 | `navigator.clipboard.writeText` + 回退方案 | `src/features/media/ui/beatsHelp.js` |
| 下载 | `<a download>` + 临时对象 URL | `CanvasRecorder` |
| 统计 | 自部署 Umami，`window.umami?.track` 安全封装 | `src/shared/analytics.js` + `vite.config.js` |

### 3.3 统计与部署

| 组件 | 方案 |
| --- | --- |
| 匿名统计 | 自部署 Umami；`vite.config.js` 的 `umamiPlugin` 在 `index.html` 的 `<!-- umami-analytics -->` 占位处注入 `<script defer>`。 |
| 环境配置 | 开发环境从 `.env.development.local`（未跟踪）读取 `UMAMI_DEV_SRC` / `UMAMI_DEV_WEBSITE_ID`；生产默认同源 `/script.js` + 线上 website-id，可用 `UMAMI_BUILD_SRC` / `UMAMI_BUILD_WEBSITE_ID` 覆盖；模板见 `.env.example`。 |
| 静态托管 | `dist/` 作为静态站点部署（建议 HTTPS）。 |
| 统计代理 | 站点 Nginx 将 `/script.js` 与 `/api/send` 同源反向代理到 Umami；`/api/send` 不缓存，使用 HTTPS 避免 Mixed Content。 |

### 3.4 测试与质量工具

| 工具 | 用途 | 说明 |
| --- | --- | --- |
| `node:test` + `node:assert/strict` | 领域单元测试、应用层集成测试 | Node 内置、零外部依赖；`npm test` 运行 `tests/`。 |
| 本机 Chrome + 临时 CDP 脚本 | 浏览器冒烟与录制回归 | 脚本保存在本机临时目录，不提交仓库；覆盖页面、录制、旋转、4K、生命周期等真实浏览器流程。 |
| Vite 构建 + 临时 outDir | 构建与统计注入检查 | 避免在仓库留下构建产物。 |

### 3.5 明确不引入的技术

- 不引入 React/Vue/Svelte 等 UI 框架。
- 不引入 Redux/Pinia 等全局状态库。
- 不引入 DI 容器、装饰器、ORM 或重型 DDD 框架。
- 不引入后端、数据库或对象存储，保持纯静态与本地隐私模型。
- 不引入 CSS 框架。

## 4. 架构总览（功能优先 + 轻量六边形）

### 4.1 分层与依赖方向

```text
┌────────────────────────────────────────────────────────────────┐
│ 表现/界面层 UI（DOM、弹窗、焦点、拖拽、Toast、照片卡片）          │
│ features/*/ui、shared/toast、replayActions、stage 渲染          │
└───────────────────────────┬────────────────────────────────────┘
                            │ 调用用例 / 订阅状态
┌───────────────────────────▼────────────────────────────────────┐
│ 应用层 Application（编排流程、会话状态、副作用调度）              │
│ showController、mediaLibrary、recordingController、              │
│ visibilityCoordinator、showPatterns                             │
└───────────────┬───────────────────────────────┬────────────────┘
                │ 纯规则/纯函数                  │ 注入适配器
┌───────────────▼────────────────┐   ┌──────────▼────────────────┐
│ 领域层 Domain（无浏览器依赖）   │   │ 基础设施层 Infrastructure   │
│ 排期/节拍计划/主题/媒体规则/    │   │ IndexedDB 仓储、照片处理、  │
│ 档位映射/录制会话状态机          │   │ CanvasRecorder、StageCompositor、│
│ features/{show,media,recording}/domain │ AudioManager、ThreeStage   │
└────────────────────────────────┘   └───────────────────────────┘
                            ▲
             src/bootstrap.js 组合根（唯一装配具体实现之处）
```

依赖规则：

- `domain/` 不依赖 DOM、Three.js、WebAudio、IndexedDB、`window`，也不直接产生随机或时钟副作用；随机与时间通过参数注入。
- `application/` 通过工厂函数参数接收依赖（仓储、音频、舞台、UI、统计等），负责流程编排与调用领域规则；核心编排可用测试替身做集成测试。
- `infrastructure/` 封装浏览器能力（IndexedDB、图片处理、MediaRecorder、Canvas 合成、WebAudio、Three.js 场景）；不反向依赖 UI/应用控制器。
- `ui/` 负责页面交互与焦点管理；不包含业务规则。
- `config/` 按关注点集中所有可调参数；`shared/` 放跨功能复用的轻量模块。
- `src/bootstrap.js` 是唯一组合根：创建具体适配器与控制器、绑定 DOM 事件、启动动画帧循环；`src/main.js` 仅导入 `bootstrap.js`。

### 4.2 为什么按功能优先组织

- 修改某个功能（如录屏档位、照片上传、终章排期）时，相关规则、用例、适配器与 UI 集中在同一 `features/<name>/` 目录，减少跨层跳转。
- 领域规则保持纯函数，方便阅读与 AI/人工定位；测试目录与功能一一对应。
- 共用模块（配置、音频、Toast、统计）留在 `config/` 与 `shared/`，避免跨功能循环依赖。

## 5. 目录结构与模块职责

```text
src/
├─ main.js                          # 极简入口：import './bootstrap.js'
├─ bootstrap.js                     # 组合根：创建实例、绑定事件、启动渲染循环
├─ beats.json                       # 内置节拍
├─ style.css                        # 页面样式与响应式布局
├─ config/
│  ├─ show.js                       # TEXT_STYLE/TEXT_COLOR_THEMES/POS/SHEEP/CROWD_BGM/TIMELINE/FINALE_SCHEDULE/BGM/BEAT_FIREWORKS/AMBIENT_PALETTE/PHOTO_SLOTS/PHOTO_REVEAL 等
│  ├─ layout.js                     # PHOTO_CARD_STYLE、LAYOUTS（landscape/portrait）
│  ├─ media.js                      # MEDIA_LIMITS（20 张/10MB/2048px/480px/50MB/300%/55s/2000 拍）
│  └─ recording.js                  # RECORD_FADE、ROTATE_HINT、RECORD_PROFILES（9 档）、MIME_CANDIDATES、QUALITY_TEXT、QUALITY_PROFILE_KEYS
├─ shared/
│  ├─ analytics.js                  # trackEvent：安全调用 window.umami?.track
│  ├─ toast.js                      # createToast：提示、结束页自动抬升
│  ├─ replayActions.js              # 结束页重播/设置按钮显隐
│  └─ audio/AudioManager.js         # WebAudio 混音、BGM 时钟、自定义音量、录制音轨、后台暂停
└─ features/
   ├─ show/
   │  ├─ domain/
   │  │  ├─ shells.js               # 倒计时/文字/小羊/终章点阵配置
   │  │  ├─ finaleSchedule.js       # computeFinaleAnchor、buildFinaleSchedule、selectFinalePhotos、shuffleWithRng
   │  │  ├─ beatPlan.js             # buildBeatPlan：节拍过滤与发射计划
   │  │  └─ themePicker.js          # pickThemeIndex：主题非连续重复选择
   │  └─ application/
   │     ├─ showPatterns.js         # 文字/小羊点阵缓存与烟花编排辅助
   │     └─ showController.js       # 演出时间轴、终章照片卡片、节拍烟花、重播收尾
   ├─ media/
   │  ├─ domain/
   │  │  ├─ beatsParser.js          # parseBeatsJson
   │  │  ├─ photoRules.js           # validatePhotoFile、applyPhotoOrder、reorderPhotoItems
   │  │  ├─ bgmRules.js             # validateBgmFile/BeatsFile/DecodedBgm、clampVolumeScale/Percent
   │  │  ├─ mediaErrors.js          # mediaErrorMessage（含配额不足中文映射）
   │  │  └─ startState.js           # deriveStartState、evaluateShowReadiness、formatMusicName
   │  ├─ application/
   │  │  └─ mediaLibrary.js         # 媒体库用例：加载/照片/自定义 BGM 与 beats/音量/就绪状态
   │  ├─ infrastructure/
   │  │  ├─ mediaRepository.js      # IndexedDB photos/music/meta 存取
   │  │  └─ photoProcessor.js       # EXIF 摆正、展示图/缩略图压缩
   │  └─ ui/
   │     ├─ mediaPanel.js           # 设置弹窗渲染与事件
   │     ├─ photoDrag.js            # Pointer Events 拖拽排序与自动滚动
   │     └─ beatsHelp.js            # beats.json 说明、AI 提示词复制
   ├─ recording/
   │  ├─ domain/
   │  │  ├─ profiles.js             # 档位解析、布局映射、舞台像素/CSS 尺寸、MIME 选择、is4kOptIn
   │  │  └─ sessionMachine.js       # reduceRecording 显式录制状态机与选择器
   │  ├─ application/
   │  │  ├─ recordingController.js  # 录制准备/启动/渐暗/保存/取消/失败与恢复
   │  │  └─ visibilityCoordinator.js# 页面隐藏/恢复：音频暂停、准备中止、录制取消、中断提示
   │  ├─ infrastructure/
   │  │  ├─ CanvasRecorder.js       # MediaRecorder 封装与下载
   │  │  └─ StageCompositor.js      # WebGL 帧 + DOM 照片卡片 + 引导 + 渐暗合成
   │  └─ ui/
   │     ├─ recordDialog.js         # 录屏确认弹窗、方向/画质选项、4K 显隐、焦点与禁用
   │     └─ rotateHintVideo.js      # 旋转引导视频加载/播放/清理
   └─ stage/
      ├─ ThreeStage.js              # WebGLRenderer/EffectComposer/布局/录制像素尺寸
      └─ render/
         ├─ world.js                # 夜空、远山、城市、大桥、海面
         ├─ patterns.js             # 文字/小羊点阵采样
         └─ fireworks/              # RocketSystem/FireworkSystem/BurstFirework/ShapeFirework/SmokeSystem
```

### 5.1 关键模块接口速览

| 模块 | 核心输入/依赖 | 对外能力 |
| --- | --- | --- |
| `bootstrap.js` | 页面 DOM、`virtual:assets`、`builtinBeats` | 装配 `audio`、`stage`、`toast`、`mediaLibrary`、`showController`、`recordingController`、`visibilityCoordinator`；绑定开始/重播/Escape/resize/visibility；驱动 RAF。 |
| `mediaLibrary.js` | `repository`、`photoProcessor`、`audio`、`audioReady`、`notify`、`setPhotoWarning`、`onChange`、`objectUrls`、`isPhotoDragActive`、`builtinBeats`、`limits` | `init`、`addPhotos`、`deletePhotoById`、`clearPhotos`、`commitPhotoOrder`、`uploadBgm`、`uploadBeats`、`resetMusic`、`setBgmVolumeFromPercent`、`persistBgmVolume`、`getState`、`getStartState`、`checkShowReady`、`getActiveBeats`、`getPhotos`、`getCustomMusic`。 |
| `showController.js` | `stage`、`audio`、`toast`、`replayActions`、`mediaLibrary`、`patternsStore`、`getRecording` | `startShow`、`update`、`updateVisuals`、`isRunning`、`refreshPhotoCardSizes`、`resetPhotoCards`、`abortToReplay`、`getPhotoCards`；按音频时钟推进演出阶段与照片卡片。 |
| `recordingController.js` | `stage`、`audio`、`audioReady`、`toast`、`track`、`show`、`dialog`、`rotateHint`、`beginShow`、`hideIntro`、`startBtn`、`replayBtn`、`canvasRecorderFactory`、`CompositorClass`、`doc`、`performanceObj`、`requestFrame` | `openRecordAsk`、`confirm`、`closeRecordAsk`、`forceCloseAsk`、`syncLayout`、`drawFrame`、`startFade`、`stopRecorder`、`handleBackgroundDuringPrepare`、`abortForBackground`、`consumeInterruptToast`、`updateCssBox`、`isActive`、`isPreparing`、`isRecording`、`canFade`、`getState`。 |
| `visibilityCoordinator.js` | `document`、`audio`、`show`、`recording`、`toast` | `handleVisibilityChange`：按当前阶段分发隐藏/恢复行为，串行化音频暂停/恢复。 |
| `AudioManager` | 音频 URL 列表、`bgmVolume`、`bgmFadeIn` | `init`、`unlock`、`decodeAudioBlob`、`setBgmBuffer`、`useBuiltinBgm`、`startBgm`/`stopBgm`/`fadeOutBgm`、`bgmTime`/`bgmDuration`、`startCrowd`/`stopCrowd`、`launch`/`boom`、`setCustomBgmVolume`、`setSfxMuted`、`createRecordingStream`、`suspendForBackground`/`resumeFromBackground`。 |
| `StageCompositor` | 目标 `width/height` | `draw(source, cards, cssW, cssH, photo, rotated)`、`drawHint`、`snapshot`、`drawFade`、`clearFade`；合影与本录共用布局公式。 |
| `CanvasRecorder` | `onSaved`/`onFail`/`onEnd` | `start(canvas, audioMix, profile)`、`stop`、`cancel`、`finish`、静态 `pickMime`、静态 `supported`。 |

## 6. 核心业务规则与流程

### 6.1 演出时间轴与终章排期

- 时间轴参数集中在 `src/config/show.js`：`CROWD_BGM`、`TIMELINE`、`FINALE_SCHEDULE`、`BGM`、`BEAT_FIREWORKS`、`PHOTO_SLOTS`、`PHOTO_REVEAL`。
- 倒计时与开场文字发射时刻由 `CROWD_BGM` 人声节点反推；`finaleLaunch` 约 15.8s 为终章照片时段起点 `F`；收尾齐放、感谢文字与重播按钮均相对终章结束时刻 `E` 计算。
- 终章排期为纯函数（`features/show/domain/finaleSchedule.js`）：

```text
tail        = finaleReplayDelay + RECORD_FADE.duration + RECORD_FADE.holdBlack = 15.2s
targetEnd   = min(targetDuration(60), bgmDuration - bgmEndGuard(0.8))   // BGM 缺失时按 targetDuration + 0.8
anchor(E)   = round(max(F + 2, targetEnd - tail), 3 位小数)
perRound    = photoCount < singlePhotoLimit(10) ? 1 : 2
rounds      = max(1, ceil(photoCount / perRound))
slotCount   = max(minSlots(8), rounds)
gap         = (E - F) / (slotCount - 1)
slotTimes   = [F + i * gap, i = 0..slotCount-1]
photoSlots  = slotCount == rounds ? [0..slotCount-1]
            : rounds == 1 ? [floor((slotCount-1)/2)]
            : [round(j * (slotCount-1) / (rounds-1)), j = 0..rounds-1]
```

- 照片 `<10` 张时每轮 1 张居中（`solo` 边界）；`≥10` 张时每轮 2 张（横屏左右/竖屏上下），奇数末张单人居中；空余时段用普通终章烟花补位。
- 主题从 `TEXT_COLOR_THEMES` 中抽取，`pickThemeIndex` 保证连续两场不重复（注入随机源便于测试）。
- 照片卡片 DOM 尺寸与录制合成器共用 `PHOTO_CARD_STYLE` 与 `LAYOUTS` 比例公式，保证预览与成片一致；单张小图允许在 `soloMaxW/soloMaxH` 边界内等比放大。

### 6.2 节拍烟花计划

- `buildBeatPlan` 接收当前生效节拍（内置 `src/beats.json` 或自定义归一化结果）、布局配置、`showEnd`、`closingAt`、`thanksAt` 等。
- 过滤规则：跳过 `time < openingQuietUntil(5.9)`、`time > showEnd - endMargin(0.2)`、收尾避让窗口 `[closingAt - 0.3, closingAt + 2.2]`、终章文字前 `time >= thanksAt - 0.5`。
- `launchAt = time - cfg.launchDur`（强拍 0.82s、普通拍 0.72s），使爆开对齐拍点；强拍按 `±0.02s` 匹配，更强半径、独立类型/配色并左右交替。
- 运行时以 `audio.bgmTime()` 为唯一时间基准，按 `launchAt <= bgmTime` 顺序发射；无 BGM 时使用内部时钟兜底。

### 6.3 媒体规则与本地存储

**照片**

```text
选择文件 → validatePhotoFile（非空/类型/≤10MB/剩余 ≤20 张）
        → processPhotoFile（EXIF 摆正；展示图最长边 ≤2048 JPEG 0.9；缩略图 ≤480 JPEG 0.82）
        → repository.savePhoto → 加入内存列表 → 刷新 UI 与顺序记录
```

- 加载时读取照片与 `meta.photoOrder`，通过 `applyPhotoOrder` 过滤失效 id 并补齐未排序项；删除/清空/拖拽后同步持久化顺序。
- 配额不足、IndexedDB 不可用等错误经 `mediaErrorMessage` 映射为中文提示。

**`beats.json` 归一化（`parseBeatsJson`）**

- 去除 UTF-8 BOM 后 `JSON.parse`；要求对象且 `beats_sec` 为数组。
- 拍点接受 number 或非空 numeric 字符串，过滤负数/非有限值，升序排序，去重间隔 `<0.04s` 丢弃；空数组报错；`>2000` 报错。
- 提供 BGM 时长时过滤 `> duration + 0.05` 的拍点，过滤后为空报错。
- `strong_beats_sec` 在 ±0.05s 内匹配最近且不重复拍点；无匹配则每 4 拍取第 1 个（索引 0,4,8…）。
- `bpm` 缺失/非法时按平均拍点间隔估算 `60 / avgInterval`（保留两位）；`duration_sec` 优先实际解码时长。

**自定义 BGM 与节拍规则（当前实现）**

```text
内置 --仅上传合法 BGM（解码 ≥55s）--> 立即启用，节拍 = 内置节拍按 BGM 时长裁剪，beatsBuiltin=true
内置 --仅上传合法 beats.json--> pendingBeats（开始禁用，提示补传 BGM）
pendingBeats --上传合法 BGM--> 若 beats 与 BGM 匹配则启用自定义节拍；匹配/校验失败则清除 pendingBeats 并回退内置节拍启用 BGM + Toast
pendingBgm --上传合法 beats.json--> 解析通过则启用自定义节拍
已启用自定义 BGM --补传合法 beats.json--> 校验通过则覆盖节拍并重新持久化；非法则保留原节拍
已启用/待配对 --恢复内置--> 清空 pending 与本地自定义记录，恢复内置 BGM/节拍
刷新恢复 --已保存音乐解码/解析失败--> 清除本地记录、恢复内置 BGM/节拍 + Toast
```

- BGM 校验：常见音频扩展名或 `audio/*`，≤50MB，解码时长 ≥55s。
- 音量：0%–300%（倍率 0–3）存储于 `meta.bgmVolume`，越界夹紧，写入使用令牌避免并发旧值覆盖新值；仅影响自定义 BGM，内置 BGM 保持基准电平。
- 开始状态由 `deriveStartState`/`evaluateShowReadiness` 纯计算：仅 `beats.json` 待配对或初始化/处理中/无照片时禁用开始；仅 BGM + 内置节拍已启用时允许开始。

### 6.4 录制档位与状态机

**档位解析（`features/recording/domain/profiles.js`）**

```text
mode = orientation === 'rotated' ? 'rotated' : orientation === 'portrait' ? 'portrait' : 'landscape'
targetLayout = mode === 'portrait' ? 'portrait' : 'landscape'   // rotated 使用横屏舞台
quality ∈ {hd, qhd, 4k} 经 QUALITY_PROFILE_KEYS 映射到 9 个档位 key
4K 档位仅在 URL query rec4k=1 时由 recordDialog 显示
```

| key | 方向 | 输出分辨率 | fps | bitrate | renderScale | rotated |
| --- | --- | --- | --- | --- | --- | --- |
| `hd` | 横屏 16:9 | 1920×1080 | 60 | 16 Mbps | 2（舞台 3840×2160） | 否 |
| `qhd` | 横屏 16:9 | 2560×1440 | 60 | 24 Mbps | 1 | 否 |
| `uhd` | 横屏 16:9（`?rec4k=1`） | 3840×2160 | 30 | 40 Mbps | 1 | 否 |
| `portraitHd` | 竖屏 9:16 | 1080×1920 | 30 | 12 Mbps | 1 | 否 |
| `portraitQhd` | 竖屏 9:16 | 1440×2560 | 30 | 20 Mbps | 1 | 否 |
| `portraitUhd` | 竖屏 9:16（`?rec4k=1`） | 2160×3840 | 30 | 40 Mbps | 1 | 否 |
| `rotatedHd` | 旋转横屏 9:16 | 1080×1920 | 30 | 12 Mbps | 2 | 是 |
| `rotatedQhd` | 旋转横屏 9:16 | 1440×2560 | 30 | 20 Mbps | 1 | 是 |
| `rotatedUhd` | 旋转横屏 9:16（`?rec4k=1`） | 2160×3840 | 30 | 40 Mbps | 1 | 是 |

- 编码优先级：`video/mp4;codecs=avc1.42E01E,mp4a.40.2` → `video/webm;codecs=vp9,opus` → `video/webm;codecs=vp8,opus` → `video/webm`；音频 192kbps；下载名 `2027跨年烟花秀.mp4|webm`。
- 旋转档位舞台按 `recordingStagePixelSize` 使用横屏 `baseW×baseH` 再乘 `renderScale`；合成时顺时针旋转 90° 写入竖屏输出画布。

**显式录制状态机（`sessionMachine.js`）**

状态：`{ status: 'idle' | 'preparing' | 'recording', selection, meta, hintActive, setupInterrupted, pendingInterruptToast }`。

| 事件 | `idle` | `preparing` | `recording` |
| --- | --- | --- | --- |
| `CONFIRM {selection}` | → `preparing`（重置会话标记） | 忽略 | 忽略 |
| `PREPARED {meta,hintActive}` | 忽略 | → `recording` | 忽略 |
| `PREPARE_FAILED` | 忽略 | → `idle` | 忽略 |
| `PREPARE_ABORTED` | 若 setupInterrupted 则清理标记，否则忽略 | → `idle`（保留 pendingToast） | 忽略 |
| `HINT_ENDED` | 忽略 | 忽略 | 仅 `hintActive=false` |
| `PAGE_HIDDEN` | 忽略 | → `idle` + `setupInterrupted=true` + `pendingInterruptToast=true` | → `idle` + `pendingInterruptToast=true` |
| `RECORDER_FINISHED` | 无残留则忽略 | 清理并 → `idle` | → `idle`（保留 pendingToast） |
| `CONSUME_INTERRUPT_TOAST` | 消费并清除标记 | 消费并清除标记 | 消费并清除标记 |

**准备与启动流程（`recordingController.confirm`）**

1. 校验 `dialog.getSelection()`，置 busy，派发 `CONFIRM`；准备期间的异步阶段通过 `checkpoint()` 检查 `setupInterrupted` 或页面隐藏，命中则抛内部中止信号。
2. 解析 mode/targetLayout/profile；方向不符时先 `stage.applyLayout(targetLayout)`；清空引导状态。
3. 在点击手势内同步 `requestFullscreen()`（失败/不存在忽略），随后 `stage.applyRecordingStage(profile)` 固定舞台像素尺寸，并等待全屏 Promise。
4. 等待两帧 `requestAnimationFrame`，确保尺寸/全屏稳定；添加 `.recording` 类；计算舞台 CSS 尺寸并同步 `updateCssBox`。
5. 创建/复用目标尺寸 `StageCompositor`；若为旋转横屏，等待 `prepareRotateHint()`（就绪超时 2500ms/加载失败跳过并 Toast）；引导可用时停止 BGM/人声、静音音效、解锁音频并预绘首帧。
6. 创建音频录制流 `audio.createRecordingStream()`，启动 `CanvasRecorder.start(compositor.canvas, audioMix, profile)`。
7. 启动失败：上报 `record_failed {reason:'start_failed'}`，派发 `PREPARE_FAILED`，恢复舞台/全屏/音频，关闭 busy 后尝试直接播放并 Toast。
8. 启动成功：记录元数据 `{orientation, quality}`（旋转档位含 `hint_ok`），上报 `record_start`；派发 `PREPARED`；隐藏开始页并强制关闭录屏弹窗；旋转引导进入 `hintActive` 并先播引导，否则直接 `beginShow()`。

**渲染、渐暗与保存**

- 每帧 `drawFrame(now)` 更新录制合成画布；旋转引导期间按 `crossfade` 时间叠化到演出，引导结束且叠化进入演出时调用 `beginShow()` 并派发 `HINT_ENDED`；若视频 `play()` 失败则立即开始演出（引导标记清除）。
- 出现重播入口时 `startFade(finish)`：捕获当前帧快照 → 1.5s 渐暗 → 0.2s 黑屏保持 → `recorder.stop()`；`onEnd` 先执行恢复，`onSaved` 上报 `record_saved` 并 Toast；`onFail` 上报 `record_failed {reason:'no_data'}`。
- 失败/取消/后台中断统一走 `restoreStageVisual()`：重置录制模式与渐暗、清理引导、恢复音效与全屏退出、释放音频录制流、`stage.restoreAfterRecording(show.isRunning())`。

### 6.5 页面生命周期协调（`visibilityCoordinator.js`）

| 当前阶段 | `hidden` 处理 | `visible` 恢复 | 统计/提示 |
| --- | --- | --- | --- |
| 空闲/设置/弹窗 | 无操作 | 无操作 | - |
| 普通演出 `show.isRunning()` | `audioPausedByHide=true`，串行队列执行 `audio.suspendForBackground()`；BGM 时钟冻结 | 串行队列 `resumeFromBackground()`，从原进度继续 | - |
| 录屏准备 `recording.isPreparing()` | `recording.handleBackgroundDuringPrepare()`：派发 `PAGE_HIDDEN`、停止音频、恢复舞台；保留弹窗 | 消费中断提示，Toast「页面进入后台，本次录屏已取消，请重新开始」；弹窗可重试 | 不上报 `record_failed` |
| 录制中（含旋转引导） `recording.isRecording()` | `recording.abortForBackground()`：保存元数据、派发 `PAGE_HIDDEN`、上报 `record_failed {reason:'interrupted'}`、`show.abortToReplay()`、关闭弹窗、`recorder.cancel()` 丢弃数据 | 消费中断提示并 Toast；显示重播入口 | 不触发下载 |
| `beginShow` 异步等待后 | 若 `document.visibilityState === 'hidden'` 直接返回；若录制在等待期间被取消也返回 | 用户重新点击开始 | - |

- 可见性触发的音频 suspend/resume 通过 `visibilityAudioTask` Promise 链串行执行，避免快速切换竞态。
- 准备阶段中断时将 `pendingInterruptToast` 排队；回到前台统一消费一次，不重复提示。

### 6.6 匿名统计

事件名与参数保持稳定：

| 事件 | 触发时机 | 参数 |
| --- | --- | --- |
| `record_ask_open` | `openRecordAsk` 成功打开弹窗 | `entry`: `start` \| `replay` |
| `record_start` | 录制器启动成功 | `orientation`、`quality`；旋转横屏含 `hint_ok` |
| `record_saved` | 录制文件保存成功 | 同 `record_start`（使用本次会话一致元数据） |
| `record_failed` | 启动失败 / 无数据 / 切后台中断 | 同方向/画质元数据 + `reason`: `start_failed` \| `no_data` \| `interrupted`；旋转横屏含 `hint_ok` |

- `trackEvent` 安全检查 `window.umami?.track` 并捕获异常；统计未注入/被拦截不影响功能。
- 事件只包含枚举值，不携带照片、音频、文件名、本地路径、用户输入等任何媒体/个人信息。

## 7. 渲染、音频与录制技术管线

### 7.1 Three.js 舞台（`ThreeStage.js`）

- `WebGLRenderer`（`NeutralToneMapping`，曝光 1.0）→ `EffectComposer` → `RenderPass` → `UnrealBloomPass(strength 0.58, radius 0.5, threshold 0.24)` → `OutputPass`。
- 场景由 `render/world.js`（夜空/低云/星空/远山/城市/大桥/海面与倒影）、`RocketSystem`、`FireworkSystem`、`SmokeSystem` 与 `render/patterns.js` 组成。
- 像素比：普通模式 `DPR_CAP = coarse pointer ? 1.5 : 2`，并限制不超过 `devicePixelRatio`；录制模式由档位 `renderScale` 与像素比 1 覆盖。
- 帧循环（`bootstrap.js`）：计算 `dt = clamp(now-last, 0, 0.05)` → `showController.update(dt)` → `stage.update(dt, clock.time)` → `showController.updateVisuals(dt)` → `stage.render()` → `recordingController.drawFrame(now)`。
- `layoutStageBox` 根据视口与 `layout.stageAspect` 计算居中等比舞台，写入 CSS 变量 `--sw/--sh/--sm`；`syncOrientation` 在空闲时按 `innerHeight > innerWidth` 切换 `portrait`/`landscape`；演出/录制中锁定布局。
- 录制时 `applyRecordingStage(profile)` 固定舞台像素尺寸与 CSS 盒子；结束后 `restoreAfterRecording(showRunning)` 恢复 DPR、布局与视口。

### 7.2 音频架构（`AudioManager`）

- 首次用户手势后创建/解锁 `AudioContext`；BGM、倒计时人声、升空/爆炸音效经各自增益/压缩支路混合到输出。
- 内置素材来自 `virtual:assets`：`bgm*`（取第一个）、`crowd*`（取第一个）、`launch*`、其余为爆炸音效；缺失 BGM 时静音并允许演出继续；缺失升空/爆炸时使用 WebAudio 合成音效。
- 自定义 BGM 支持 0–300% 增益，经软限幅保护避免削波；内置 BGM 不受自定义音量系数影响。
- `bgmTime()` 基于 `AudioContext.currentTime` 与起始锚点计算；无 BGM 时退化为内部时钟。
- `createRecordingStream()` 将混音输出接入 `MediaStreamAudioDestinationNode`，返回 `{ stream, release() }` 供录制器音轨使用；自定义 BGM 与音效均在录制流中同步生效。
- `suspendForBackground()` / `resumeFromBackground()` 挂起/恢复 `AudioContext`，冻结 BGM 时钟；旋转引导期先停旧 BGM/人声、`setSfxMuted(true)`、提前解锁音频，在叠化进入演出时再启动正式音轨。

### 7.3 合成画布与录制器

- `StageCompositor` 输出画布尺寸等于档位 `width×height`；绘制时把 WebGL 帧缩放/旋转写入，再按 `PHOTO_CARD_STYLE` 与 `LAYOUTS` 的卡片位置、倾斜、边界公式绘制 DOM 照片卡片（含光晕边距缓存），并支持引导帧与渐暗快照。
- `CanvasRecorder` 合并 `canvas.captureStream(fps)` 与音频录制流轨道为 `MediaRecorder`；`start/stop/cancel/finish` 管理状态，`pickMimeType` 选择首个受支持 MIME（均不支持时不传 `mimeType`）；保存时生成对象 URL 触发 `<a download>`。
- 录制准备/失败/取消/保存的事件顺序保持为：`onEnd`（恢复阶段）先于 `onSaved` / `onFail`。

## 8. 数据模型与持久化

### 8.1 IndexedDB Schema（`ny-fireworks` v2）

```text
DB: ny-fireworks (version 2)
├─ photos (keyPath: id)
│   └─ { id, name, createdAt, size, type, width, height, blob(JPEG), thumb(JPEG) }
├─ music (keyPath: key)
│   └─ key='custom' → { key, bgmName, beatsName, beatsBuiltin, size, duration, beats:{bpm,duration_sec,beats_sec,strong_beats_sec}, bgmBlob }
└─ meta (keyPath: key)
    ├─ key='photoOrder' → { key, ids: string[] }
    └─ key='bgmVolume' → { key, value: number(0–3) }
```

- 数据库升级保持幂等，仅在缺少 store 时创建，不删除既有用户数据。
- 所有事务通过仓储层统一处理 `oncomplete/onerror/onabort` 与配额错误映射；领域层与 UI 不直接访问 `indexedDB`。
- 照片 `createdAt` 单调递增保证 `getAll()` 顺序稳定；用户顺序由 `meta.photoOrder` 覆盖。

### 8.2 内存模型与领域数据

| 模型 | 字段 | 说明 |
| --- | --- | --- |
| `PhotoItem` | `id, name, createdAt, width, height, url, thumbUrl, blob, thumb` | 应用层使用对象 URL 渲染，不直接操作 DOM。 |
| `CustomMusic` | `bgmName, beatsName, beatsBuiltin, size, duration, beats, blob, buffer` | 自定义 BGM 运行时与持久化视图；`beatsBuiltin` 表示当前节拍来自内置节拍。 |
| `PendingMusic` | `pendingBgm?` / `pendingBeats?` | 仅 `beats.json` 等待配对的状态；`pendingBgm` 只在异步启用流程中短暂存在。 |
| `FinaleSchedule` | `F, anchor, bgmDuration, perRound, rounds, slotCount, gap, slotTimes, photoSlotIndices` | `buildFinaleSchedule` 返回的纯数据。 |
| `RecordingState` | `status, selection, meta, hintActive, setupInterrupted, pendingInterruptToast` | `sessionMachine` 的显式状态。 |
| `RecordingMeta` | `{ orientation, quality, hint_ok? }` | 用于 `record_start/saved/failed` 的一致元数据。 |

## 9. 兼容性与响应式设计

### 9.1 浏览器能力与降级

| 能力 | 不满足/不可用时的行为 |
| --- | --- |
| WebGL2 | 当前无软件渲染回退（建议使用较新桌面 Chrome/Edge）。 |
| WebAudio | 相关错误捕获；缺失 BGM 时静音并按内部时钟推进演出。 |
| IndexedDB | 打开失败/阻塞/超限给出中文错误；不崩溃；已有数据读取失败时回退默认内置配置（照片需重新上传）。 |
| 图片 EXIF 摆正 | 优先 `createImageBitmap(..., { imageOrientation:'from-image' })`，失败回退 `<img>` 解码。 |
| `MediaRecorder` + `captureStream` | `CanvasRecorder.supported()` 为 false 时跳过录屏弹窗，直接播放。 |
| MP4 编码 | 不支持时按 VP9/VP8 WebM 回退；文件名扩展名随容器变化。 |
| Fullscreen API | 请求失败/不可用继续窗口模式录制。 |
| 旋转引导视频 | 加载超时（2500ms）或播放失败时跳过引导并 Toast，录制继续。 |
| Clipboard API | 复制失败走备用复制方案并 Toast。 |
| Umami 脚本 | 未注入/被拦截/网络失败时 `trackEvent` 安全跳过。 |
| 内置 BGM/音效缺失 | BGM 静音；升空/爆炸使用合成音效。 |

### 9.2 响应式规则

1. **舞台**：固定 16:9（`landscape`）或 9:16（`portrait`），在视口内等比缩放居中，任何比例不拉伸。
2. **方向切换**：`innerHeight > innerWidth` 选择竖屏；空闲实时同步，演出/录制期间锁定；录屏选择方向与当前布局不同时先切换布局。
3. **录制像素**：档位固定输出与舞台像素；旋转档位内部使用横屏舞台渲染并在合成时顺时针旋转 90°。
4. **CSS 断点**：`@media (orientation: portrait), (max-width: 640px)` 处理竖屏/窄屏；`@media (orientation: landscape) and (max-height: 560px)` 处理矮横屏紧凑布局（Toast 置顶、弹窗可滚动）。
5. **安全区**：使用 `env(safe-area-inset-*)`；结束页 Toast 根据重播按钮位置动态抬升。
6. **输入**：Pointer Events 统一鼠标/触摸拖拽排序；移动端手柄触控区域与删除/关闭按钮保持可点；弹窗支持 Escape 按优先级关闭并在关闭后返回焦点。
7. **性能自适应**：DPR 上限粗指针 1.5 / 其余 2；横竖屏环境烟花上限分别为 10/12/3/6 与 7/9/2/5；照片入库前压缩控制 IndexedDB 与纹理内存。

### 9.3 布局差异

| 项 | 横屏 landscape | 竖屏 portrait |
| --- | --- | --- |
| 舞台比例 | 16:9 | 9:16 |
| 烟花横向缩放 `burstXScale` | 1 | 0.24 |
| 照片卡片 | 左右并排（`.295/.39`、`.705/.41`，倾斜 -5°/5°）；单张居中 `.5/.42` | 上下堆叠（`.5/.265`、`.5/.735`，倾斜 -3°/3°）；单张居中 `.5/.5` |
| 双张照片边界 | maxW 0.33 / maxH 0.64 | maxW 0.78 / maxH 0.38 |
| 单张照片边界 | soloMaxW 0.46 / soloMaxH 0.68 | soloMaxW 0.86 / soloMaxH 0.52 |
| 环境烟花上限（常规/收尾/感谢/重播后） | 10 / 12 / 3 / 6 | 7 / 9 / 2 / 5 |

## 10. 测试体系

### 10.1 仓库内自动化测试（`npm test`）

- 命令：`node --test tests`（零外部依赖），当前 **12 个测试套件、81 个用例**。
- `tests/unit/`（9 个文件）：只测纯领域模块，不触达 DOM/Three.js/WebAudio/IndexedDB：
  - `finaleSchedule.test.js`：终章锚点、排期槽位、筛选与随机洗牌。
  - `beatPlan.test.js`：静默窗口、发射提前量、强拍类型/配色、左右交替。
  - `themePicker.test.js`：主题抽取与不连续重复。
  - `beatsParser.test.js`：BOM、字符串数字、排序去重、强拍匹配、BPM、越界过滤与所有错误文案。
  - `photoRules.test.js`：照片校验、顺序合并、重排不修改输入。
  - `bgmRules.test.js`：BGM/节拍/解码校验、音量夹紧、配额错误映射。
  - `startState.test.js`：音乐名格式、开始按钮状态、就绪检查。
  - `recordingProfiles.test.js`：3 方向 × 3 档位映射、4K 开关、舞台像素与 CSS 尺寸、MIME 选择。
  - `sessionMachine.test.js`：全部状态转移、非法事件忽略、隐藏/中止/完成与中断提示标记。
- `tests/integration/`（3 个文件）：用测试替身验证应用层编排：
  - `mediaLibrary.test.js`：初始化恢复、照片增删清/排序/并发、BGM-only 内置节拍、待配对回退、beats 覆盖、音量持久化、就绪状态。
  - `recordingController.test.js`：录制准备顺序、四向/多档位输出、旋转引导与失败降级、后台中止/取消、渐暗保存、统计事件。
  - `visibilityCoordinator.test.js`：准备/录制/演出三种阶段隐藏恢复、音频串行队列与中断提示仅消费一次。

### 10.2 浏览器冒烟与完整录制（本机临时脚本，不提交仓库）

- 使用本机 Chrome + CDP 脚本在临时 Vite 端口（非 5173）运行，覆盖：页面启动与照片持久化、媒体设置与节拍帮助、BGM-only/配对/音量、照片拖拽排序、横竖屏/小屏布局、录屏弹窗与关闭保护、旋转引导与降级、9 档位（含 `?rec4k=1` 4K 与生产构建检查）、完整 ~60s 录制、重播设置/重播录制、页面后台生命周期与统计事件。
- 完整录制类脚本耗时约 60 秒/次，作为发布前本地回归执行；测试素材全部为脚本生成的合成图片/音频。
- 注意：开发环境若配置了 `.env.development.local` 中的 Umami 测试统计，页面会产生预期的统计脚本/上报请求；隐私断言需排除该预期统计请求；不要为通过测试修改应用统计配置。

### 10.3 测试约定与隐私

- 仅使用合成测试素材；任何测试不读取、不写入真实个人照片/音乐。
- 自动化测试不写仓库内 `dist/`、截图或视频；临时端口与输出目录放在系统临时目录。
- 领域函数通过注入 `rng`、时钟与端口替身保持确定性；避免依赖真实等待的领域断言。
- 可选覆盖率参考：`node --test --experimental-test-coverage tests`；重点保障领域模块分支覆盖。

### 10.4 需求验收映射

| 需求 | 主要验证手段 |
| --- | --- |
| FR-PHOTO-01~08 | `photoRules`、`mediaLibrary` 集成测试、浏览器上传/排序/持久化冒烟 |
| FR-MUSIC-01~10 | `beatsParser`/`bgmRules`/`startState` 单测、`mediaLibrary` 集成测试、BGM 音量与配对冒烟 |
| FR-SHOW-01~10 | `finaleSchedule`/`beatPlan`/`themePicker` 单测、排期与横竖屏冒烟、完整录制走查 |
| FR-RECORD-01~10 | `recordingProfiles`/`sessionMachine` 单测、`recordingController` 集成测试、录屏弹窗/旋转/4K/完整录制冒烟 |
| FR-LIFECYCLE-01~05 | `sessionMachine` 单测、`visibilityCoordinator` 集成测试、后台切换冒烟 |
| FR-UI-01~06 | 视口矩阵与键盘冒烟、手动真机走查 |
| FR-ANALYTICS-01~04 | `recordingController` 事件断言、统计事件冒烟、构建注入检查 |
| FR-PRIVACY-01~04 | 冒烟网络请求审计（排除预期统计后无外部上传）、Git 跟踪文件检查 |
| FR-FALLBACK-01~07 | 单测/集成失败分支、引导失败与音轨缺失场景冒烟 |

## 11. 部署与运维

1. `npm run build` 生成静态文件（默认 `dist/`，已在 `.gitignore` 中），部署到 HTTPS 静态站点；本地构建验证可使用临时 `outDir` 并在结束后清理。构建使用相对基路径（`base: './'`）和相对资源路径（`./audio/...`、`./videos/rotate90.mp4`），同一份 `dist/` 可部署在域名根路径或 GitHub Pages 项目子路径。
2. 仓库提供 `.github/workflows/deploy-pages.yml`：推送到 `main` 或手动触发时执行 `npm test` → `npm run build`，通过 `actions/deploy-pages` 发布 `dist/`。启用时需将 GitHub Pages 的 Source 设为 GitHub Actions，默认访问地址为 `https://<用户名>.github.io/ny-fireworks/`；如配置仓库 Variables `UMAMI_BUILD_SRC` / `UMAMI_BUILD_WEBSITE_ID`，workflow 会透传给构建（未配置时继续使用 `/script.js`，在无代理的 Pages 上安全降级）。
3. 生产统计使用同源 `/script.js` 与 `/api/send`，由站点 Nginx 反向代理到 Umami；`/api/send` 设置 `Cache-Control: no-store`。自定义域名站点与 GitHub Pages 共存时，两者为独立站点源，IndexedDB 数据不互通。
4. `vite.config.js` 注入逻辑：
   - 开发（`vite`）：`UMAMI_DEV_SRC` / `UMAMI_DEV_WEBSITE_ID`，为空不注入；
   - 构建（`vite build`）：默认 `/script.js` + 线上 website-id，可用 `UMAMI_BUILD_SRC` / `UMAMI_BUILD_WEBSITE_ID` 覆盖。
5. `.env*.local` 已被 `.gitignore` 忽略；开发统计地址/端口、Umami 后台账号、数据库端口与服务器信息仅保存在运维侧或本地未跟踪文件，仓库只保留 `.env.example` 占位模板。
6. 发布前检查：`npm test` 通过 → `npm run build` 成功 → 关键浏览器冒烟/录制回归通过 → 无敏感信息或用户照片进入 Git。

## 12. 已知限制与后续演进

- 浏览器冒烟脚本目前保留在本机临时目录，尚未纳入仓库与 CI；后续可整理为仓库内可选脚本（复用本机 Chrome，不下载浏览器二进制）。
- 无 WebGL2 时不提供软件渲染回退；建议在首屏增加明确的不支持提示。
- 移动端/Safari/Firefox 的 `MediaRecorder` 编码与 `captureStream` 行为差异较大，录屏能力以真实设备验证为准，不支持时自动隐藏录屏入口。
- 4K 档位仅通过 `?rec4k=1` 开放，文件体积与编码压力较大，适合桌面高性能设备。
- 可访问性可继续补充 ARIA、焦点陷阱、键盘替代拖拽重排与对比度审查。
- 审计日志仍保持零私有信息：统计仅含方向、画质、入口、原因与 `hint_ok` 等枚举值。

## 13. 文档维护约定

- 需求变化先更新 [需求文档](./requirements.md)，再同步本技术方案与 README。
- 目录、模块接口或测试命令变化时同步更新第 5、10 节与 README 项目结构。
- 文档示例中的统计地址、账号与部署信息一律使用占位符，不写入真实开发环境地址/端口或运维凭据。
