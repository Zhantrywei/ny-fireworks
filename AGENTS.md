# AGENTS.md

本文件面向参与本仓库的 AI 代理与协作者，只记录高价值的架构约束、不可回归行为和工作约定。完整说明见：
- [README.md](./README.md)：使用说明、录屏档位、部署与统计代理。
- [ARCHITECTURE.md](./ARCHITECTURE.md)：架构定位、依赖规则、设计模式与推荐阅读顺序。
- [docs/requirements.md](./docs/requirements.md)：需求与非功能约束。
- [docs/technical-design.md](./docs/technical-design.md)：架构、核心流程与测试体系。

## 常用命令

```bash
npm run dev      # Vite 开发服务器
npm run build    # 生产构建到 dist/（已忽略，不提交）
npm test         # node --test，零外部依赖
```

测试位于 `tests/unit`（9 个领域单测文件）和 `tests/integration`（3 个应用层集成测试文件），当前基线为 12 个套件、81 个用例全部通过。新增测试沿用 `node:test` + `node:assert/strict`，不要引入测试框架依赖。

## 架构规则

- 入口只有两行：`src/main.js` 导入 `src/bootstrap.js`；`src/bootstrap.js` 是唯一组合根，负责装配适配器、用例、控制器和事件监听。
- 代码按功能组织：`src/features/{show,media,recording,stage}`，每个功能内按需区分 `domain/`、`application/`、`infrastructure/`、`ui/`。
- 依赖方向：
  - `domain/` 只放纯规则与纯函数，不得依赖 DOM、Three.js、WebAudio、IndexedDB 或 `window`；随机数与时钟通过参数注入。
  - `application/` 通过工厂参数接收依赖，负责流程编排，便于用测试替身做集成测试。
  - `infrastructure/` 封装浏览器能力与 Three.js 渲染，不反向依赖 UI/控制器。
  - `ui/` 只处理交互、焦点和展示，不承载业务规则。
- 可调参数集中在 `src/config/`（`show.js`、`layout.js`、`media.js`、`recording.js`），不要散落到业务模块。
- 跨功能公共能力放 `src/shared/`（统计、Toast、重播入口、`AudioManager`）。
- 保持轻量依赖：运行时只依赖 `three`，开发期只依赖 `vite`；不要引入 UI 框架、状态库、后端或额外测试依赖。

## 不可回归行为

- 统计事件名与参数保持稳定：
  - `record_ask_open`：`{ entry: 'start' | 'replay' }`
  - `record_start` / `record_saved`：`{ orientation, quality }`，旋转横屏额外含 `hint_ok`
  - `record_failed`：同上元数据加 `reason: 'start_failed' | 'no_data' | 'interrupted'`
- 录屏档位解析在 `src/features/recording/domain/profiles.js`，共 9 档：`hd/qhd/uhd`、`portraitHd/Qhd/Uhd`、`rotatedHd/Qhd/Uhd`，输出与码率参数修改前先核对需求文档。
- 4K 仅在 URL 带 `?rec4k=1` 时显示；默认弹窗只有 1080p/2K 六档，无参数时不得残留 4K 按钮。
- 自定义音乐规则：
  - 仅上传 BGM 时立即用内置节拍按 BGM 时长裁剪启用（`beatsBuiltin=true`），之后再上传合法 `beats.json` 可覆盖节拍。
  - 仅上传 `beats.json` 为待配对状态并阻止开始，直到补传 BGM。
  - 待配对节拍与 BGM 组合失败时，清除待配对节拍并回退内置节拍启用 BGM，同时提示用户。
  - 刷新恢复时已保存音乐解码或解析失败，应清除本地记录并回退内置音乐。
- 页面生命周期语义（`src/features/recording/application/visibilityCoordinator.js`）：
  - 普通演出隐藏时挂起音频并冻结时钟，可见后恢复。
  - 录屏准备阶段隐藏：中止准备、恢复舞台、保留弹窗；不上报 `record_failed`，回到前台提示重新开始。
  - 录制中隐藏：取消本次录制、丢弃数据、上报 `record_failed { reason: 'interrupted' }`、回到重播入口并提示。
- 录制准备阶段需在点击手势内同步发起全屏请求，再等待异步阶段；异步检查点需响应页面隐藏与中断标记。
- 旋转横屏档位使用横屏舞台渲染并顺时针旋转 90°，开头播放引导视频；引导加载/播放失败时跳过引导并继续录制。
- 生产构建使用相对资源路径（`base: './'`、`./audio/...`、`./videos/...`），以同时兼容自定义域名根路径与 GitHub Pages 子路径；新增静态资源引用须保持相对路径，开发服务器仍使用 `/`。
- 匿名统计使用 `src/shared/analytics.js` 的 `trackEvent` 安全调用 `window.umami?.track`，统计未加载或被拦截不得影响功能，事件参数不得加入照片、音频、文件名、路径等个人信息。

## 隐私、数据与测试约定

- 用户照片、BGM、`beats.json` 和音量设置仅保存在浏览器 IndexedDB（数据库 `ny-fireworks` v2，store 为 `photos`、`music`、`meta`），不得到达任何服务器。
- 不提交真实个人照片、音乐或 `public/photos/*` 内容；测试与冒烟只使用脚本生成的合成素材。
- `.env*.local` 已被忽略，可能包含私有开发统计地址/端口；仓库与文档只使用占位符，模板见 `.env.example`。
- 自动化测试不写仓库内的 `dist/`、截图或视频；浏览器冒烟/完整录制脚本放在仓库外的临时目录，使用临时端口，不干扰已有开发服务器。
- 验证构建时使用临时 `outDir` 并在结束后清理，不要在仓库留下构建产物或临时截图。
- 改动后至少运行 `npm test`；涉及构建配置或统计注入时再运行 `npm run build`（输出使用临时目录）。
- 未经明确要求不要执行 `git commit` / `git push`，也不要修改用户 git 配置。

## 文档维护

- 需求变化先更新 `docs/requirements.md`，再同步 `docs/technical-design.md` 与 `README.md`。
- 目录、模块接口、测试命令或事件参数变化时同步更新本文件和对应文档；避免把 README 全文复制进本文件。
- 文档示例中的服务器、Umami 地址、账号与数据库信息统一使用占位符。
