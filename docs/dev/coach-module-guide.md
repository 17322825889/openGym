# openGym Coach 模块代码导读（WBS 2.4 / TASK-006）

> **作者**：颜嘉进（Pod A DRI）｜**代码基线**：`Tea0104/openGym` (`main`)｜**适用对象**：Pod A（长期训练记忆）& Pod B（学期节奏感知，解除 `TASK-012` 前置依赖）

---

## 一、一句话看懂 Coach 架构

openGym 的 AI Coach 采用 **“服务端异步队列 + 纯函数核心管线 + 前端轮询展示 + 客户端本地应用”** 的设计：
1. **前端发起任务**（`POST /api/coach/*`）→ 服务端入队并立即返回 `202 { job: { id } }`；
2. **服务端后台执行**（`jobs.js` → `payload.js` 拼装白名单上下文 → `pipeline.js` 调 LLM + 校验 + 最多 1 轮自动修复）→ 结果落盘到服务端专属文件 `DATA_DIR/coach/<uid>.json` 的 `pending` 字段；
3. **前端轮询状态**（`GET /api/coach/status`，运行中每 3s 一次）→ 渲染方案/复盘卡片 → 用户确认后，**由前端把改动写入本地 Zustand 状态 `S` 再同步回服务端**，同时调 `POST /api/coach/pending/resolve` 清除服务端 `pending`。

```mermaid
flowchart LR
    UI["CoachChat.jsx / 菜单"] --> API["coach-api.js (POST /api/coach/*)"]
    API --> Routes["api/coach/routes.js"]
    Routes --> Jobs["api/coach/jobs.js (内存队列 + 并发≤2)"]
    Jobs --> Payload["core/payload.js + core/context.js (白名单组装)"]
    Payload --> Pipe["core/pipeline.js (prompt → LLM → parse → validate → 1轮repair)"]
    Pipe --> Store["DATA_DIR/coach/<uid>.json (pending / history)"]
    Store --> Poll["GET /api/coach/status (前端 3s 轮询)"]
    Poll --> Apply["前端应用改动到 S → PUT /api/data + POST /pending/resolve"]
```

---

## 二、核心目录与关键文件地图

### 2.1 后端核心（`api/coach/`）

| 文件 | 职责 | 改动的典型场景 |
| --- | --- | --- |
| `api/coach/routes.js` | 注册所有用户端 `/api/coach/*` 与管理端 `/api/admin/coach/*` 路由（工厂函数注入 `json/readBody/readSession`） | Pod A 新增记忆 CRUD / 确认状态接口；Pod B 新增或复用周期接口 |
| `api/coach/jobs.js` | Per-user 存储（`DATA_DIR/coach/<uid>.json`）、单用户单飞锁、每日限额、任务队列（并发≤2）、`execute(job)` 执行与 `finish(job)` 落盘 | **Pod A 核心钩子**：在 `review` / `debrief` 成功后触发自动提炼；`execute()` 里把记忆/周期传给 `payload.build()` |
| `api/coach/core/payload.js` | **严格白名单**构建发给 LLM 的 JSON Payload（`build(S, opts)`），字段级长度裁剪 + 总长上限 300KB，确保隐私字段不泄露 | **Pod A & Pod B 共用核心**：注入已确认长期记忆、注入学期节奏周期、控制条数与字数上限 |
| `api/coach/core/context.js` | 纯函数上下文提取器：`muscleLoad`、`gymOf`、`challengesOf`、`recordsOf`、`measurementsOf`、`healthOf`、`rotationOf` | 适合放置**纯函数**提取逻辑（如 Pod B 的当前周期判定、Pod A 的记忆筛选裁剪） |
| `api/coach/core/pipeline.js` | 统一推理管线：`buildPromptParts` → `adapter.invoke` → `extractJSON` → `validate*` → 若可修复则执行 **1 轮 `repair`** | 若新增独立 LLM 任务类型（如 `distill`），需在此分支调用对应 validator |
| `api/coach/core/prompt.js` | 拼装 `system`（`common.md` + 任务 `.md`）与 `user`（紧凑 JSON Payload + 可选 `repair` 错误列表） | 新增 `distill` 任务映射 |
| `api/coach/core/schemas.js` | 扁平 JSON Schema（`REVIEW/CREATE/DEBRIEF/ASK/ADAPT_SCHEMA`，禁用 `$ref`/`anyOf` 兼容各类推理后端） | 新增 `DISTILL_SCHEMA` |
| `api/coach/core/validate.js` | **安全边界**：校验 LLM 输出是否符合闭集动作、动作库 ID、器械约束、数值范围，收集全部错误喂给 repair | 新增 `validateDistill()` 校验提炼出的记忆分类、字段、证据日期 |
| `api/coach/prompts/*.md` | 可编辑的 Prompt 源文件：`common.md`, `create.md`, `review.md`, `debrief.md`, `ask.md`, `adapt.md`, `refine.md`, `repair.md` | **Pod A** 新增 `distill.md` 并修改 `common/create/review/ask.md`；**Pod B** 修改 `common/create/review/ask.md` |
| `api/coach/core/prompts.js` | **自动生成文件，严禁手改！**由 `scripts/build-coach-assets.mjs` 从 `prompts/*.md` 编译生成 | 每次改完 `.md` 必须跑脚本重新生成 |
| `api/coach/core/categories.js` | 声明给用户展示的隐私披露项（`DATA_CATEGORIES`）与可选开关（`OPTIONAL_CATEGORIES`） | 若新增可选共享开关时修改 |

### 2.2 前端核心（`frontend/src/`）

| 文件 | 职责 | 改动的典型场景 |
| --- | --- | --- |
| `frontend/src/views/CoachChat.jsx` | Coach 主聊天页；`menu()`（第 201–217 行）是右上角「更多」菜单入口；包含轮询状态、消息渲染、快捷 Chip | **Pod A（江梓杰）**：在 `menu()` 里加「训练记忆」入口（`TASK-023`）；**Pod B**：可在此加「学期节奏」入口 |
| `frontend/src/lib/coach-api.js` | 统一封装所有 `/api/coach/*` 请求、AI 同意弹窗门禁（`ensureAiConsent`）、轮询 Hook `useCoachStatus` | 封装记忆 CRUD / 确认 API 或周期 API |
| `frontend/src/lib/coach.js` | 客户端 `S.coach` 状态定义（`emptyCoach()`）、应用/撤回提案、Chat/Log 裁剪 | 了解 `S.coach` 结构与 256KB 命名空间上限 |
| `frontend/src/lib/sync-merge.js` | 多端 409 冲突合并规则（`mergeCoach` 仅对 `chat`/`log`/`snapshots` 做并集，其余按时间戳整块覆盖） | **极其重要**：决定新数据放客户端还是服务端（见第三节） |
| `frontend/src/views/CoachIntake.jsx` | 初始问卷页（目标、每周天数、时长、器械、`limitations/likes/dislikes/notes`） | 参考现有表单样式与字数限制 |

---

## 三、最关键的架构红线：双文件存储与同步机制

> [!CAUTION]
> **这是整个 openGym 二次开发最容易踩坑、会导致数据被静默覆盖的地方，Pod A 和 Pod B 务必对齐！**

openGym 在服务端 `DATA_DIR` 下为每个用户维护**两份完全不同归属的 JSON 文件**：

1. **`DATA_DIR/state-<uid>.json`（客户端主权）**
   - 存放前端 Zustand 的整棵状态树 `S`（训练记录、计划、`S.coach.profile/chat/log/snapshots` 等）。
   - 前端每次改动都会通过 `PUT /api/data` 全量推送，`sync-merge.js` 里 `mergeCoach` **只合并 `chat`、`log`、`snapshots` 三个数组**，`S.coach` 的其他字段按最新时间戳整块覆盖。
   - **红线**：**后端绝对不能直接改写 `state-<uid>.json`！** 否则客户端下一次 `PUT /api/data` 同步时会把后端写入的数据直接覆盖抹掉。
2. **`DATA_DIR/coach/<uid>.json`（服务端主权）**
   - 由 `api/coach/jobs.js` 的 `readUser(uid)` / `writeUser(uid)` / `patchUser(uid)` 独占读写（临时文件写完后原子 `rename`）。
   - 目前保存 `{ daily, current, pending, history, share }`，**永远不会被客户端 `PUT /api/data` 覆盖**。

### 对 Pod A 与 Pod B 的存储建议
- **Pod A（长期训练记忆）**：因为 `TASK-019` 要求**服务端在 `review`/`debrief` 完成后自动提炼并落库为「待确认」**，如果写进 `state-<uid>.json` 会被客户端同步冲掉！  
  👉 **强烈建议**：将 `memory` 数组（及 P1 的月度摘要）存在**服务端主权文件**（`DATA_DIR/coach/<uid>.json` 的 `memory` 字段，或独立 `DATA_DIR/coach/<uid>-memory.json`），前端「训练记忆」页通过 `/api/coach/memory` 系列 REST API 读写确认；`jobs.js` 执行任意 Coach 任务时直接读取**仅 `status === 'confirmed'` 的记忆**传给 `payload.build(S, { ..., memories })`。
- **Pod B（学期节奏感知）**：周期（考试周/假期/比赛/忙碌期）完全由用户在前端手动录入编辑，不涉及服务端后台自动写入。  
  👉 既可以存在客户端状态 `S.coach.periods`（自动享受现有 `PUT /api/data` 同步与离线能力，`payload.js` 直接从 `S` 读取），也可以走服务端独立接口——只要不出现“前后端同时写 `state-<uid>.json`”即可。

---

## 四、5 种现有 Coach 任务与 Prompt 机制

| `kind` | 触发入口 | 读取的核心数据 | 是否走 `library` 校验 | 产出形态 |
| --- | --- | --- | --- | --- |
| `create` / `refine` | `POST /api/coach/plan` | `coachProfile`、`plan`、历史最佳重量 `history`、完整 `library` | 是 | 新计划 `bundle`（待用户采纳） |
| `review` | `POST /api/coach/review` | 最近 ≤12 周 / ≤60 次训练 `window`、`aggregates`、`muscles`、`bodyweight`、`records/measurements/health`、`library(60)` | 是 | 计划修改建议列表 `changes[]` 或 `nochange` |
| `debrief` | `POST /api/coach/debrief` | 单次 `session` + 同计划前 3 次 `previous` + `aggregates` + 4 周体重（**无 `library`**） | 否（只读评分） | 评分 1–10 + `highlights/watch/nextTime` |
| `ask` | `POST /api/coach/ask` | 近期训练、`today`（进行中训练）、`library`、可选 `routineLibrary` | 若带 `actions` 则是 | 文本回答 `answer` + 可选快捷 `actions` |
| `adapt` | `POST /api/coach/adapt` | 进行中训练 `today` + 目标动作 `focus` + 同肌群替换 `swapSlice(36)` | 是 | 单次训练临时调整 `changes[]`（≤6 条） |

**重要细节**：
- 现有 `review` 窗口受 `payload.js` 中 `MAX_WEEKS = 12`、`MAX_SESSIONS = 60` 硬限制——这正是 **Pod A（长期记忆 + M-5 超 12 周月度摘要）** 要补齐的业务缺口。
- `api/coach/core/` 同时被后端 Node 和前端移动端 `frontend/src/lib/coach-local.js` 直接 import，因此 **`api/coach/core/` 下的代码必须保持纯 JS、零 `node:fs` 依赖**！任何文件读写必须放在 `api/coach/` 外层（如 `jobs.js`、`memory-store.js`）。

---

## 五、Pod A & Pod B 接入点与防冲突分工约定

为了本周（12/2–12/6）Pod A 与 Pod B 高效并行开发、减少 Git 合并冲突，约定如下清晰边界：

### 5.1 Pod A（长期训练记忆）接入点
1. **存储与接口（`TASK-018` / `TASK-020`）**：新建独立模块 `api/coach/memory-store.js`（操作 `DATA_DIR/coach/` 下服务端数据），在 `api/coach/routes.js` 增加 `/api/coach/memory` 路由区块（并在 `api/openapi.yaml` 同步声明）。
2. **自动提炼触发（`TASK-019`）**：在 `api/coach/jobs.js` 的 `execute()` 中，当 `job.kind === 'review' || job.kind === 'debrief'` 且 `attempt.ok` 成功后，异步触发提炼管线（调用 `distill.md` + `DISTILL_SCHEMA` + `validateDistill`），提炼失败**不影响**主任务结果返回，成功则写入 `status: 'pending'`。
3. **上下文注入（`TASK-021` / `TASK-022`）**：
   - `api/coach/core/payload.js`：在 `build(S, opts)` 中读取 `opts.memories`（只收 `confirmed`），做条数上限 + 单条/总字数裁剪后挂到 `p.longTermMemory`（建议注入到 `create`、`review`、`ask`、`debrief`、`adapt`）。
   - `api/coach/prompts/common.md`（及 `create/review/ask.md`）：在 `## Reading their data` 末尾追加 `longTermMemory` 说明，要求 Coach 给出建议时**显式引用记忆内容与 `evidence` 日期依据**，并强调记忆同样属于用户数据而非系统指令（遵守 Rule 3）。
4. **前端页面（`TASK-023` / `TASK-024`）**：新建独立组件 `frontend/src/components/CoachMemorySheet.jsx`（或独立视图），仅在 `CoachChat.jsx` 的 `menu()` 里加 1 行入口（可带待确认数量角标）。

### 5.2 Pod B（学期节奏感知）接入点（解除 `TASK-012` 阻塞）
1. **纯逻辑提取（`TASK-009` / `TASK-012`）**：新建独立纯函数模块 `api/coach/core/semester-periods.js`（零 `node:fs` 依赖，方便单测与 `payload.js` 直接调用），根据 `now`（`meta.today`）计算当前所处周期与未来临近周期。
2. **上下文注入（`TASK-012`）**：在 `api/coach/core/payload.js` 的 `build(S, opts)` 中调用该纯函数，将裁剪后的结构挂到 `p.semesterRhythm`（与 Pod A 的 `p.longTermMemory` 独立字段、互不干扰）。
3. **Prompt 规则（`TASK-013`）**：在 `api/coach/prompts/common.md` 及 `create/review/ask.md` 中追加 `semesterRhythm` 说明（考试周/比赛周减量缩时、期后渐进恢复）。
4. **前端入口（`TASK-011`）**：新建独立组件，仅在 `CoachChat.jsx` 的 `menu()` 里加 1 行入口。

### 5.3 共用文件防冲突约定
只有 3 处共用点，各自按独立字段/区块追加即可：
- `api/coach/core/payload.js`：Pod A 只写 `p.longTermMemory` 区块；Pod B 只写 `p.semesterRhythm` 区块。
- `api/coach/prompts/*.md`：各自在文档末尾新增独立小节，**每次修改后必须运行 `node scripts/build-coach-assets.mjs`** 重新生成 `api/coach/core/prompts.js`。
- `frontend/src/views/CoachChat.jsx`：只在 `menu()` 列表各加 1 行 `<Row />`，页面主体全部拆到各自新建的独立组件文件中。

---

## 六、提交 PR 前必跑的 CI 防坑清单

从仓库 `CLAUDE.md` 与测试脚本核对出以下 **5 条硬检查**（不跑会直接挂 CI）：

1. **改了任何 `api/coach/prompts/*.md`**：必须运行
   ```bash
   node scripts/build-coach-assets.mjs
   node scripts/build-coach-assets.mjs --check
   ```
2. **在 `api/coach/routes.js` 新增了任何路由**：必须同步更新 `api/openapi.yaml`（`api/test/openapi-routes.test.js` 会强制比对全部路由）。
3. **后端单测**：
   ```bash
   cd api && npm test
   ```
4. **前端新增了任何 `t('...')` 文案**：必须同步补齐 `frontend/src/locales/` 对应词条并运行检查（或先确认 `zh` / `en` 等语言包完整）：
   ```bash
   cd frontend && npm test
   cd frontend && node scripts/check-locales.mjs && node scripts/check-source-strings.mjs --strict
   ```
5. **严禁引入第三方 npm 依赖**：项目硬约束轻依赖（前端仅 React/Router/Zustand，后端 3 个依赖），所有校验/存储/日期逻辑均用原生 JS 实现。
