# ROADMAP.md — CiteLedger 去孤立路线（2026-11-29）

> 现状：产品是一个自成一体的岛——入口只有自家网页（问）、知识只靠手动上传（知）、回答完即结束（达）。
> 本文档给出三个方向的落地方案，按「热身 → 杠杆 → 管道」排序，每个方向可独立拍板启动。

## 通用事实（三个方向共同依赖的既有能力）

- SSE 问答协议固定 `meta→delta*→citations→usage→done`；`QaService` 可进程内直接调用（无需 HTTP 自跳）
- 权限过滤在检索层 SQL（以发起用户的 deptId 为 scope）——**任何新入口都必须以"某个真实用户身份"发起**，权限模型不被绕过
- 计量三段式（预扣/结算/部分结算）按用户与部门归属，scene=qa 可复用
- 文档摄取：BullMQ 队列 + checksum 去重 + 版本递增 + DLQ 重放，全部现成
- 时效治理：`expiresAt` / `possiblyOutdated` 语义已建

---

## 方向 B：嵌入组件 embed.js（✅ 已落地，PR #70）

> 2026-11-29 落地：`/kb/embed` 精简问答页 + `assets/embed.js` 气泡脚本（Shadow DOM + iframe，零依赖）+ `POST /auth/embed` 换票（`EMBED_JWT_SECRET` 共享密钥 → `EMBED_USER_EMAIL` 账号 token 对）。嵌入会话令牌走内存覆盖（不落 localStorage，不与主应用登录态互相覆盖）。⚠️ 演示形态：secret 暴露在宿主页 DOM 属性；生产升级路径 = 门户后端签发带 deptId 声明的短时 JWT（换票端点校验声明），接口已预留。

## 方向 B（原方案存档）：嵌入组件 embed.js（热身，1–2 天，无外部依赖）

**做什么**：一行 `<script src="https://<host>/embed.js" data-dept="...">` 贴进任意内部门户/OA，页面右下角浮出提问气泡，点开是精简问答窗（无侧栏、无导航），回答带引用与跳转原文链接。

**架构**：
- 前端：新增 `/kb/embed` 精简路由（复用 Chat 页问答内核，隐藏侧栏/模式切换/会话管理，单轮或多轮内存会话）
- `embed.js`：vanilla IIFE（零依赖，~200 行），Shadow DOM 画气泡按钮 + 内嵌 `<iframe src="/kb/embed">`，天然样式隔离
- 鉴权：新增 `POST /auth/embed`——门户后端用共享 secret（`EMBED_JWT_SECRET`）签发短时效 JWT（claim: deptId, exp≤10min），换常规 token 对；或最简形态：固定只读部门 token（env 配置，仅演示用）
- 反代注意：跨域嵌入需配 `Content-Security-Policy: frame-ancestors <门户域>`；同源部署无此问题

**验收**：任意外部 HTML 页面贴一行脚本 → 气泡出现 → 提问返回带引用回答 → 引用链接可跳回完整版页面。

**风险**：token 签发约定需要门户端配合（最简形态无此依赖）；跨域时 CSP 需配置。

---

## 方向 A：IM 机器人（杠杆最大，3–5 天 + 平台接入各 1–2 天，需外部凭据与公网回调）

**做什么**：员工在企微/飞书/钉钉里 @机器人 提问 → 机器人以**该员工绑定的 CiteLedger 身份**走完整问答链路 → 回帖答案 + 引用卡片（可点跳转原文页）。

**架构**：
- 新增 `apps/api/src/integrations/` 模块：`BotAdapter` 接口（收消息/回卡片/解回调签名）+ 三平台实现（企微自建应用回调 AES / 飞书事件订阅 / 钉钉 Stream）
- **身份绑定**：新表 `im_bindings`（userId, platform, imUserId, 唯一）+ 绑定码流程——管理员或用户在 CiteLedger 生成 10 分钟一次性绑定码，IM 里发送绑定码完成关联；未绑定用户收到引导卡片。所有提问以绑定用户的 deptId 走检索权限过滤，**越权防护与网页端完全一致**
- 问答：进程内直调 `QaService`（无 SSE，累积 delta 后整卡发送；长回答按卡片上限截断并附「查看全文」链接）
- 引用卡片：title/versionNo/headingPath 渲染进卡片元素，链接 `{PUBLIC_BASE_URL}/kb/messages/{id}`
- 计量与限流：scene=qa 原样复用；新增平台级限流（防群刷）

**推进顺序建议**：企微先行（自建应用回调最成熟）→ 飞书 → 钉钉。

**验收**：绑定账号 @机器人问「差旅住宿西部上限」→ 回帖含 500 元/晚 + 引用卡片[1]，点开跳到原文票据；B 部门成员 @机器人问 A 部门受限文档 → 拒答（权限过滤生效）。

**风险**：**公网回调是硬依赖**（本地开发需内网穿透，或等有部署环境再做联调）；三平台卡片协议差异大，Adapter 层要留出差异位；绑定码是账号安全关键路径（一次性 + 短时效 + 失败次数限制）。

---

## 方向 C：知识自动汇入管道（2–4 天，对象存储 connector +2 天）

**做什么**：监听共享目录（NAS/网盘同步盘/OSS 前缀），文件落进来自动摄取入库，知识库自己长大。

**架构**：
- 新增 `apps/watcher`（独立进程，chokidar 监听本地/挂载目录；OSS 用定时 list + ETag 对比）
- **目录约定 = 元数据**：`<根>/<部门名>/<可见性 department|company|whitelist>/<标题>.md`；文件头部沿用 seed-docs 的 HTML 注释元数据（title/expiresAt 可覆盖，parser 已存在）
- 入库复用：把 `documents.service` 的上传内核抽成可复用 service 函数，watcher 调用——checksum 相同跳过（幂等）、同 title 新内容自动递增版本、失败进 DLQ（重放 UI 已有）
- 删除策略：源目录删除**默认标记过期而非物理删除**（安全默认，治理页可手动物理删）
- 半成品防护：mtime 静默期（写入停止 3s 才摄取）

**验收**：往监听目录放一份带元数据头的 md → 30s 内文档页出现并进入摄取 → 就绪后可检索引用；改内容 → 版本 +1；删除 → 文档标记过期不可检索。

**风险**：目录→部门的映射约定需要使用方自律；并发写大文件靠静默期兜底；OSS connector 的列举费用与频率需配置上限。

---

## 推进建议

**B（热身，无依赖，先验证嵌入形态）→ A（杠杆最大，凭据/公网就绪后启动）→ C（管道，可与 A 并行）**。

每个方向启动时按仓库惯例：新分支 → 实现 → tsc/单测/E2E 全绿 → PR 绿 CI 合并；涉及新表的（A 的 im_bindings）先出 Prisma migration。
