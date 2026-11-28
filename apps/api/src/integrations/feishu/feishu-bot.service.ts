import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import * as Lark from '@larksuiteoapi/node-sdk';
import { AppEnv, ENV } from '@app/common';
import type { CitationDto } from '@lib/contracts';
import { AppLogger } from '@app/common';
import { PrismaService } from '@app/prisma';
import { QaService, type QaStreamSink } from '../../qa/qa.service';
import type { AuthedUser } from '../../auth/auth.service';
import { BindCodesService } from '../bind-codes.service';
import { parseBotMessage } from './feishu-text';
import { buildAnswerCard, buildBindGuideCard, buildBindOkCard, buildPendingCard } from './feishu-card';

/** 飞书消息事件里机器人真正用到的字段（SDK 事件结构的手工子集） */
interface FeishuMessageEvent {
  header?: { event_id?: string };
  event?: {
    message?: {
      message_id?: string;
      message_type?: string;
      chat_type?: 'p2p' | 'group';
      content?: string;
    };
    sender?: { sender_id?: { open_id?: string } };
  };
}

/**
 * 飞书机器人（长连接模式，无公网回调依赖）：
 * 收消息 → 绑定校验 → 以绑定用户的身份进程内直调 QaService → 卡片回帖。
 * 权限过滤、计量、限流与网页端完全一致；机器人只是又一个"入口"。
 */
@Injectable()
export class FeishuBotService implements OnModuleInit, OnModuleDestroy {
  private ws?: Lark.WSClient;
  /** 同一 IM 用户并发只允许一问（上一问没答完先婉拒） */
  private readonly busy = new Map<string, boolean>();
  /** 简易滑动窗口限流：openId → 时间戳数组 */
  private readonly seen = new Map<string, number[]>();
  /** 绑定尝试限流（独立窗口，10/分钟） */
  private readonly bindSeen = new Map<string, number[]>();
  /** 飞书事件会重复投递（重连/重试），按 event_id 去重 */
  private readonly dedupe = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly qa: QaService,
    private readonly bindCodes: BindCodesService,
    @Inject(ENV) private readonly env: AppEnv,
    private readonly logger: AppLogger,
  ) {}

  get enabled(): boolean {
    return Boolean(this.env.feishu.appId && this.env.feishu.appSecret);
  }

  onModuleInit(): void {
    if (!this.enabled) {
      this.logger.log('FEISHU_APP_ID/SECRET 未配置，飞书机器人不启动');
      return;
    }
    // 测试环境（单测/E2E）绝不连真实飞书：凭据在本机 .env 里，测试进程一律跳过
    if (this.env.nodeEnv === 'test') return;
    // 后台启动：长连接失败不阻塞 API bootstrap
    void this.start();
  }

  onModuleDestroy(): void {
    // SDK 未暴露显式 disconnect API（进程退出由连接随进程终止）；保留引用防止 GC
    void this.ws;
  }

  private async start(): Promise<void> {
    const client = new Lark.Client({ appId: this.env.feishu.appId!, appSecret: this.env.feishu.appSecret! });
    const dispatcher = new Lark.EventDispatcher({});
    dispatcher.register({
      'im.message.receive_v1': async (data: unknown) => {
        await this.onMessage(data as FeishuMessageEvent, client);
      },
    });
    this.ws = new Lark.WSClient({ appId: this.env.feishu.appId!, appSecret: this.env.feishu.appSecret! });
    await this.ws.start({ eventDispatcher: dispatcher });
    this.logger.log('feishu bot connected (long connection mode)');
  }

  private async onMessage(data: FeishuMessageEvent, client: Lark.Client): Promise<void> {
    const eventId = data.header?.event_id;
    const messageId = data.event?.message?.message_id;
    const openId = data.event?.sender?.sender_id?.open_id;
    if (!eventId || !messageId || !openId) return;

    // 去重：重复投递直接吞掉
    if (this.dedupe.has(eventId)) return;
    this.dedupe.set(eventId, Date.now());
    if (this.dedupe.size > 1000) {
      const cutoff = Date.now() - 3600_000;
      for (const [k, t] of this.dedupe) if (t < cutoff) this.dedupe.delete(k);
    }

    const message = data.event?.message;
    if (message?.message_type !== 'text') {
      // 群聊里非文本（图片/文件等）直接忽略，避免噪音；私聊才提示
      if (message?.chat_type === 'group') return;
      await this.reply(client, messageId, { msg_type: 'text', content: JSON.stringify({ text: '目前只看得懂文字消息，请直接输入问题。' }) });
      return;
    }

    let raw = '';
    try {
      raw = String(JSON.parse(message.content ?? '{}').text ?? '');
    } catch {
      raw = '';
    }
    const parsed = parseBotMessage(raw);
    // 群聊里只有 @ 没有正文 → 忽略，避免打扰
    if (parsed.kind === 'question' && !parsed.text) return;

    this.logger.log(`feishu bot recv: kind=${parsed.kind} openId=${openId.slice(0, 8)}…`);

    // 绑定尝试宽松限流（10/分钟）：防对绑定码的盲猜刷查；解绑不限流
    if (parsed.kind === 'bind' && !this.allowBind(openId)) {
      await this.reply(client, messageId, {
        msg_type: 'text',
        content: JSON.stringify({ text: '绑定尝试太频繁，一分钟后再试。' }),
      });
      return;
    }
    if (parsed.kind === 'bind') return void (await this.handleBind(parsed.text, openId, client, messageId));
    if (parsed.kind === 'unbind') return void (await this.handleUnbind(openId, client, messageId));

    // 限流：与网页端同口径（每分钟 N 次）
    if (!this.allow(openId)) {
      await this.reply(client, messageId, {
        msg_type: 'text',
        content: JSON.stringify({ text: '问得太快啦，一分钟内请稍作休息再问。' }),
      });
      return;
    }
    if (this.busy.get(openId)) {
      await this.reply(client, messageId, {
        msg_type: 'text',
        content: JSON.stringify({ text: '上一问还在翻登记簿，等它贴完票据再来。' }),
      });
      return;
    }
    this.busy.set(openId, true);
    try {
      await this.handleQuestion(parsed.text, openId, client, messageId);
    } finally {
      this.busy.set(openId, false);
    }
  }

  private allow(openId: string): boolean {
    const limit = this.env.qa.rateLimitPerMin;
    const now = Date.now();
    const arr = (this.seen.get(openId) ?? []).filter((t) => now - t < 60_000);
    if (arr.length >= limit) {
      this.seen.set(openId, arr);
      return false;
    }
    arr.push(now);
    this.seen.set(openId, arr);
    return true;
  }

  /** 绑定尝试限流（固定 10/分钟，与问答配额无关） */
  private allowBind(openId: string): boolean {
    const now = Date.now();
    const arr = (this.bindSeen.get(openId) ?? []).filter((t) => now - t < 60_000);
    if (arr.length >= 10) {
      this.bindSeen.set(openId, arr);
      return false;
    }
    arr.push(now);
    this.bindSeen.set(openId, arr);
    return true;
  }

  private async handleBind(code: string, openId: string, client: Lark.Client, messageId: string): Promise<void> {
    const userId = await this.bindCodes.consume(code);
    if (!userId) {
      await this.reply(client, messageId, {
        msg_type: 'text',
        content: JSON.stringify({ text: '绑定码无效或已过期（10 分钟一次性）。请在 CiteLedger 左下角重新获取。' }),
      });
      return;
    }
    const user = await this.prisma.user.findUnique({ where: { id: userId }, include: { department: true } });
    if (!user) {
      await this.reply(client, messageId, {
        msg_type: 'text',
        content: JSON.stringify({ text: '绑定码对应的账号不存在，请确认后重新获取。' }),
      });
      return;
    }
    await this.prisma.imBinding.upsert({
      where: { platform_imUserId: { platform: 'feishu', imUserId: openId } },
      create: { userId, platform: 'feishu', imUserId: openId },
      update: { userId },
    });
    await this.reply(client, messageId, {
      msg_type: 'interactive',
      content: JSON.stringify(buildBindOkCard(user.email, user.department.name)),
    });
  }

  private async handleUnbind(openId: string, client: Lark.Client, messageId: string): Promise<void> {
    const removed = await this.prisma.imBinding.deleteMany({ where: { platform: 'feishu', imUserId: openId } });
    await this.reply(client, messageId, {
      msg_type: 'text',
      content: JSON.stringify({ text: removed.count > 0 ? '已解绑。再次使用请重新绑定。' : '你还没有绑定过。' }),
    });
  }

  private async handleQuestion(question: string, openId: string, client: Lark.Client, messageId: string): Promise<void> {
    const binding = await this.prisma.imBinding.findUnique({
      where: { platform_imUserId: { platform: 'feishu', imUserId: openId } },
    });
    if (!binding) {
      await this.reply(client, messageId, {
        msg_type: 'interactive',
        content: JSON.stringify(buildBindGuideCard('绑定 XXXXXX', this.env.publicBaseUrl)),
      });
      return;
    }
    const row = await this.prisma.user.findUnique({ where: { id: binding.userId } });
    if (!row) {
      await this.reply(client, messageId, {
        msg_type: 'text',
        content: JSON.stringify({ text: '绑定的账号已失效，请重新绑定。' }),
      });
      return;
    }
    const user: AuthedUser = { userId: row.id, email: row.email, role: row.role, deptId: row.departmentId };

    // 会话归属：优先复用既有会话（被删后 SetNull → 重建），网页端会话列表可直接翻阅飞书问答
    let conversationId = binding.conversationId;
    if (conversationId) {
      const exists = await this.prisma.conversation.findFirst({ where: { id: conversationId, userId: user.userId }, select: { id: true } });
      if (!exists) conversationId = null;
    }
    if (!conversationId) {
      const conv = await this.qa.createConversation(user, '飞书问答');
      conversationId = conv.id;
      await this.prisma.imBinding.update({ where: { id: binding.id }, data: { conversationId } });
    }

    await this.reply(client, messageId, {
      msg_type: 'interactive',
      content: JSON.stringify(buildPendingCard()),
    });

    let answer = '';
    let citations: CitationDto[] = [];
    let hitCount = 0;
    let latencyMs = 0;
    let costCny = 0;
    let streamError: string | null = null;

    const sink: QaStreamSink = {
      open: (meta) => {
        hitCount = meta.retrieval.hitCount;
      },
      delta: (t) => {
        answer += t;
      },
      citations: (list) => {
        citations = list;
      },
      usage: (u) => {
        costCny = u.costEstimated;
      },
      done: (d) => {
        latencyMs = d.latencyMs;
      },
      // ask() 走 error 事件路径时不抛异常（流正常终止）：必须把错误透出到卡片，否则用户收到空回答
      error: (e) => {
        streamError = e.message;
        hitCount = e.retrieval?.hitCount ?? hitCount;
      },
    };

    try {
      await this.qa.ask({
        conversationId,
        user,
        question,
        requestId: `feishu-${messageId.slice(0, 12)}`,
        sink,
      });
    } catch (err) {
      await this.reply(client, messageId, {
        msg_type: 'text',
        content: JSON.stringify({ text: `这一问翻登记簿失败了：${err instanceof Error ? err.message : '未知错误'}` }),
      });
      return;
    }

    await this.reply(client, messageId, {
      msg_type: 'interactive',
      content: JSON.stringify(
        buildAnswerCard({
          question,
          answer: streamError ? `⚠️ ${streamError}` : answer,
          citations: streamError ? [] : citations,
          hitCount,
          latencyMs,
          costCny,
          appUrl: `${this.env.publicBaseUrl}/kb`,
        }),
      ),
    });
  }

  private async reply(
    client: Lark.Client,
    messageId: string,
    data: { msg_type: string; content: string },
  ): Promise<void> {
    try {
      await client.im.message.reply({
        path: { message_id: messageId },
        data,
      });
    } catch (err) {
      this.logger.error(`feishu reply failed: ${String(err)}`);
    }
  }
}
