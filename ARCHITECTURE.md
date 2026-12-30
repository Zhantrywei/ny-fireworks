# 架构说明

本文档用较短篇幅说明项目的架构定位、依赖规则、核心设计模式与阅读路径，便于人和 AI 协作时快速建立统一的心智模型。更完整的技术细节见 [docs/technical-design.md](./docs/technical-design.md)，面向代理的硬性约束见 [AGENTS.md](./AGENTS.md)。

## 架构定位

本项目没有采用单一 GoF 设计模式，也不是严格意义上的某一种前端方法论，而是以下架构风格与原则的组合：

- **Feature-first / 纵切架构（Vertical Slice Architecture）**：按业务功能组织代码，而不是按纯技术类型横向堆放。
- **轻量 DDD**：每个功能内部按 `domain / application / infrastructure / ui` 区分职责，领域规则保持纯函数。
- **前端模块化单体（Modular Monolith）**：基于原生 ES Modules、Vite 与 Three.js，不引入 UI 框架、状态库、后端或 DI 容器。
- **Hexagonal Architecture / Ports and Adapters（端口与适配器）**：应用层通过工厂参数接收依赖，基础设施层隔离浏览器能力与 Three.js 渲染。
- **Functional Core, Imperative Shell（纯函数核心 + 命令式外壳）**：领域规则不依赖 DOM、Three.js、WebAudio、IndexedDB 或 `window`；副作用集中在应用编排与基础设施适配层。
- **Composition Root + 手动依赖注入**：由唯一组合根创建对象、注入依赖并绑定事件。

这种组织方式与 Feature-Sliced Design（FSD）有相似之处，但不是严格的 FSD 方法论，没有引入 `app/pages/widgets/entities` 那套固定层级。

“人类和 AI 都易读”不是正式的标准架构名称，业内通常只是口语化地称为 **AI-friendly / legible architecture**。这种可读性来自明确的目录边界、依赖方向、显式状态、集中装配与可执行测试，而不是某个模式名称本身。

## 核心原则

### 1. 按功能纵切

代码位于 `src/features/{show,media,recording,stage}`，需要修改某个业务能力时，相关代码集中在对应功能目录中。

```text
src/
├─ main.js                      # 极简入口，只导入 bootstrap
├─ bootstrap.js                 # 唯一组合根
├─ config/                      # 可调参数集中管理
├─ shared/                      # 跨功能公共能力
└─ features/
   ├─ show/                     # 演出时间轴、终章排期、节拍计划
   ├─ media/                    # 照片与自定义音乐
   ├─ recording/                # 录屏档位、状态机、生命周期
   └─ stage/                    # Three.js 舞台与渲染
```

### 2. 依赖方向固定

| 层 | 职责 | 约束 |
| --- | --- | --- |
| `domain/` | 纯业务规则、纯函数、状态机 | 不得依赖 DOM、Three.js、WebAudio、IndexedDB 或 `window`；随机数与时钟通过参数注入 |
| `application/` | 流程编排、用例协调 | 通过工厂参数接收依赖，便于使用测试替身做集成测试 |
| `infrastructure/` | 浏览器 API、IndexedDB、Three.js、录制与音频适配 | 不反向依赖 UI 或控制器 |
| `ui/` | 交互、焦点和展示 | 不承载业务规则 |

其他约束：

- 可调参数集中在 `src/config/`（`show.js`、`layout.js`、`media.js`、`recording.js`）。
- 跨功能公共能力放在 `src/shared/`（统计、Toast、重播入口、`AudioManager`）。
- 运行时只依赖 `three`，开发期只依赖 `vite`。

### 3. 唯一组合根与显式装配

[src/bootstrap.js](./src/bootstrap.js) 是唯一的 Composition Root，负责创建适配器、用例、控制器并绑定 DOM 事件。[src/main.js](./src/main.js) 只负责导入它。阅读业务如何启动时，从 `bootstrap.js` 开始即可看到完整依赖关系。

## 使用的设计模式

| 模式 / 手法 | 在本项目中的体现 | 位置示例 |
| --- | --- | --- |
| Composition Root（组合根） | 统一创建依赖并装配应用 | `src/bootstrap.js` |
| 手动依赖注入 / Factory Function | 应用层通过 `createXxx(deps)` 接收依赖 | `features/*/application/*.js` |
| Ports and Adapters（端口与适配器） | 应用层定义依赖接口，基础设施层提供浏览器与 Three.js 实现 | `features/media/infrastructure/`、`stage/ThreeStage.js` 等 |
| Repository（仓储） | 封装 IndexedDB 照片与音乐持久化 | `features/media/infrastructure/mediaRepository.js` |
| State Machine（状态机） | 用显式状态、事件和标记表达录制会话生命周期 | `features/recording/domain/sessionMachine.js` |
| Application Controller / 流程编排 | 协调演出、录屏、媒体等领域流程 | `features/show/application/showController.js`、`features/recording/application/recordingController.js` |
| Coordinator（协调器） | 统一处理页面可见性变化与音频/录制协作 | `features/recording/application/visibilityCoordinator.js` |
| 表驱动配置 / 简化策略选择 | 使用配置映射选择录制档位与输出参数 | `features/recording/domain/profiles.js` |
| Adapter（适配器） | 隔离录制、合成、渲染、音频与统计等外部能力 | `CanvasRecorder.js`、`StageCompositor.js`、`AudioManager.js`、`shared/analytics.js` |
| Test Doubles（测试替身） | 注入假的仓储、时钟和录制端口验证流程 | `tests/integration/` |

项目**没有**引入 DI 容器、CQRS、Event Sourcing、Redux 等重型模式，这是有意保持轻量的取舍。

## 推荐的阅读顺序

1. `src/main.js` → `src/bootstrap.js`：先看应用如何装配。
2. `src/config/`：了解演出、布局、媒体与录屏的可调参数。
3. `src/features/*/domain/`：先读纯规则与状态机。
4. `src/features/*/application/`：再看流程编排与依赖注入。
5. `src/features/*/infrastructure/` 与 `ui/`：最后看浏览器能力适配和界面交互。
6. `tests/unit/` 与 `tests/integration/`：把测试当作可执行的行为说明。

## 为什么这样组织

- **改动局部化**：一个业务需求通常只需修改对应功能目录，减少跨层跳跃。
- **规则可验证**：领域层保持纯函数，测试无需启动浏览器或渲染舞台。
- **依赖关系可预测**：固定依赖方向避免基础设施反向渗透到业务规则。
- **生命周期显式化**：录制等复杂流程使用状态机，减少散落的布尔标记和隐式分支。
- **装配入口唯一**：组合根集中展示对象创建与事件绑定，便于人和 AI 追踪调用链。
- **约束可维护**：目录边界、配置位置、测试命令和不可回归行为由 `AGENTS.md` 与自动化测试共同约束。

需要注意：这种分层会增加少量文件数量和间接层；对小型脚本并不划算，但在本项目这种包含演出、媒体、录屏和 3D 渲染多个关注点的前端应用里，能显著降低理解与修改成本。“AI 友好”也不是自动获得的属性，仍依赖仓库持续维护清晰的目录约定、文档和测试。
