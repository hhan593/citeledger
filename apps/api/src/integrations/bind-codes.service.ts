import { HttpException, Inject, Injectable } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { AppEnv, ENV, REDIS } from '@app/common';
import type Redis from 'ioredis';

const CODE_TTL_SEC = 600; // 10 分钟一次性
// 去掉易混淆的 I/O/0/1，用户要手抄进 IM
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_KEY = (code: string): string => `bind:code:${code}`;
const USER_KEY = (userId: string): string => `bind:user:${userId}`;
const ISSUE_WINDOW_SEC = 3600;

/** 飞书绑定码：10 分钟一次性，同一用户同时只有一个有效码（重发即作废旧码），每小时最多发 5 次 */
@Injectable()
export class BindCodesService {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: AppEnv,
  ) {}

  async issue(userId: string): Promise<{ code: string; expiresInSec: number }> {
    const used = await this.redis.incr(`bind:issue:${userId}`);
    if (used === 1) await this.redis.expire(`bind:issue:${userId}`, ISSUE_WINDOW_SEC);
    if (used > 5) throw new HttpException('绑定码获取过于频繁，请一小时后再试', 429);

    // 旧码作废：换新码即覆盖 user→code 映射，旧 code 查不到当前映射即失效
    const code = Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    await this.redis.set(CODE_KEY(code), userId, 'EX', CODE_TTL_SEC);
    await this.redis.set(USER_KEY(userId), code, 'EX', CODE_TTL_SEC);
    return { code, expiresInSec: CODE_TTL_SEC };
  }

  /** 消费绑定码：一次性；码必须是该用户当前持有的码（重发旧码失效） */
  async consume(code: string): Promise<string | null> {
    const userId = await this.redis.get(CODE_KEY(code));
    if (!userId) return null;
    const current = await this.redis.get(USER_KEY(userId));
    if (current !== code) return null;
    await this.redis.del(CODE_KEY(code), USER_KEY(userId));
    return userId;
  }
}
