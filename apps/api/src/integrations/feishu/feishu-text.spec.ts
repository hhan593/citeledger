import { describe, expect, it } from 'vitest';
import { parseBotMessage } from './feishu-text';

describe('parseBotMessage（飞书消息文本解析）', () => {
  it('问题：普通文本原样返回', () => {
    expect(parseBotMessage('差旅住宿西部上限是多少？')).toEqual({
      kind: 'question',
      text: '差旅住宿西部上限是多少？',
    });
  });

  it('问题：群聊 @ 占位符被剥离', () => {
    expect(parseBotMessage('@_user_1 差旅住宿标准是什么')).toEqual({
      kind: 'question',
      text: '差旅住宿标准是什么',
    });
  });

  it('问题：只有 @ 没有正文 → 空问题（调用方忽略）', () => {
    expect(parseBotMessage('@_user_1')).toEqual({ kind: 'question', text: '' });
  });

  it('绑定：支持中文冒号/空格分隔，码统一大写', () => {
    expect(parseBotMessage('绑定 ab12cd')).toEqual({ kind: 'bind', text: 'AB12CD' });
    expect(parseBotMessage('绑定：AB12CD')).toEqual({ kind: 'bind', text: 'AB12CD' });
    expect(parseBotMessage('绑定   zz9988')).toEqual({ kind: 'bind', text: 'ZZ9988' });
  });

  it('绑定：缺码或码形不对按普通问题处理（不误吞）', () => {
    expect(parseBotMessage('绑定')).toEqual({ kind: 'question', text: '绑定' });
    expect(parseBotMessage('绑定一下流程是什么')).toEqual({ kind: 'question', text: '绑定一下流程是什么' });
  });

  it('解绑', () => {
    expect(parseBotMessage('解绑')).toEqual({ kind: 'unbind', text: '' });
    expect(parseBotMessage('  解绑  ')).toEqual({ kind: 'unbind', text: '' });
  });
});
