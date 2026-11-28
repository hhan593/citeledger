/**
 * 飞书消息文本解析（纯函数，便于单测）：
 * 群聊 @机器人 的消息 content 里是 "@_user_1 问题…" 占位符，需按 mentions 还原并剔除。
 */

export interface ParsedBotMessage {
  /** 绑定 / 解绑 / 问题 */
  kind: 'bind' | 'unbind' | 'question';
  /** 绑定码或问题正文 */
  text: string;
}

export function parseBotMessage(rawText: string): ParsedBotMessage {
  // mentions 占位（@_user_N）先剥掉；普通空白折叠
  let text = rawText
    .replace(/@_user_\d+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const bind = text.match(/^绑定[:：\s]*([A-Za-z0-9]{4,10})$/);
  if (bind) return { kind: 'bind', text: bind[1].toUpperCase() };

  if (/^解绑$/.test(text)) return { kind: 'unbind', text: '' };

  // 群聊里只有 @ 没有正文 → 不响应
  if (!text) return { kind: 'question', text: '' };
  return { kind: 'question', text };
}
