import type { CitationDto } from '@lib/contracts';

/** 飞书卡片元素长度上限（保守值，超限截断并提示去完整版查看） */
const ANSWER_MAX_CHARS = 2600;

/** 机器人回答卡片：答案（markdown）+ 引用票据行 + 检索元信息 + 跳完整版按钮 */
export function buildAnswerCard(input: {
  question: string;
  answer: string;
  citations: CitationDto[];
  hitCount: number;
  latencyMs: number;
  costCny: number;
  appUrl: string;
}): Record<string, unknown> {
  let answer = input.answer;
  if (answer.length > ANSWER_MAX_CHARS) {
    answer = `${answer.slice(0, ANSWER_MAX_CHARS)}…\n\n（回答过长已截断，完整内容点下方按钮查看）`;
  }

  const elements: Record<string, unknown>[] = [
    { tag: 'markdown', content: answer },
  ];

  if (input.citations.length > 0) {
    const lines = input.citations.map(
      (c) =>
        `[${c.no}] 《${c.title}》v${c.versionNo} · ${c.headingPath || '（无章节）'}` +
        (c.possiblyOutdated ? ' · ⚠️可能已过期' : ''),
    );
    elements.push({ tag: 'hr' });
    elements.push({ tag: 'markdown', content: `**引用票据**\n${lines.join('\n')}` });
  }

  elements.push({
    tag: 'note',
    elements: [
      {
        tag: 'plain_text',
        content: `检索 ${Math.max(0, input.hitCount)} 块 · ${(input.latencyMs / 1000).toFixed(1)}s · 成本 ¥${input.costCny.toFixed(6)}`,
      },
    ],
  });
  elements.push({
    tag: 'action',
    actions: [
      {
        tag: 'button',
        text: { tag: 'plain_text', content: '📖 打开 CiteLedger 查看完整版' },
        type: 'primary',
        url: input.appUrl,
      },
    ],
  });

  return {
    config: { wide_screen_mode: true },
    elements,
  };
}

/** 未绑定引导卡片 */
export function buildBindGuideCard(bindCodeHint: string, appUrl: string): Record<string, unknown> {
  return {
    config: { wide_screen_mode: true },
    elements: [
      { tag: 'markdown', content: '还不知道你是谁 —— 先完成一次绑定才能提问（权限按你 CiteLedger 账号的部门隔离）。' },
      {
        tag: 'markdown',
        content: [
          '**绑定步骤**',
          `1. 打开 CiteLedger：${appUrl}`,
          '2. 点左下角「飞书绑定」按钮，获取 10 分钟内有效的绑定码',
          `3. 在这里发送：${bindCodeHint}`,
        ].join('\n'),
      },
    ],
  };
}

/** 绑定成功卡片 */
export function buildBindOkCard(email: string, deptName: string): Record<string, unknown> {
  return {
    config: { wide_screen_mode: true },
    elements: [
      { tag: 'markdown', content: `✅ 绑定成功：**${email}**（${deptName}）` },
      { tag: 'markdown', content: '现在直接发问题即可，回答会带引用票据；权限与你在网页端完全一致。' },
    ],
  };
}

/** 占位卡片（长回答等待期） */
export function buildPendingCard(): Record<string, unknown> {
  return {
    config: { wide_screen_mode: true },
    elements: [{ tag: 'markdown', content: '正在翻登记簿…（模型回答需要一些时间，引用票据随后贴上）' }],
  };
}
