import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import type { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '@app/prisma';
import { REDIS } from '@app/common';
import type Redis from 'ioredis';
import { baseUrlOf, login, unwrap } from './helpers';

// 嵌入换票用例：测试自行注入密钥（CI 环境无 .env，AppModule 创建于 beforeAll，赋值先于解析生效）
const EMBED_SECRET = 'test-embed-secret';
process.env.EMBED_JWT_SECRET = EMBED_SECRET;

describe('Integrations E2E（IM 绑定码）', () => {
  let app: NestFastifyApplication;
  let base: string;
  let token: string;

  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), { logger: ['error'] });
    await app.init();
    await app.listen(0, '127.0.0.1');
    base = baseUrlOf(app);
    token = await login(base, 'alice@a-dept.com');
    // 清掉限流计数（历史运行可能已把 alice 一小时的签发额度用掉）
    const prisma = app.get(PrismaService);
    const redis = app.get<Redis>(REDIS);
    const alice = await prisma.user.findUniqueOrThrow({ where: { email: 'alice@a-dept.com' } });
    await redis.del(`bind:issue:${alice.id}`);
  });

  afterAll(async () => {
    await app.close();
  });

  it('未登录获取绑定码 → 401', async () => {
    const res = await request(base).post('/integrations/bindcode');
    expect(res.status).toBe(401);
  });

  it('登录后签发绑定码：6 位大写码 + 600s 有效期', async () => {
    const res = await request(base).post('/integrations/bindcode').set('Authorization', `Bearer ${token}`);
    expect(res.status).toBe(201);
    const data = unwrap(res.body) as { code: string; expiresInSec: number };
    expect(data.code).toMatch(/^[A-Z0-9]{6}$/);
    expect(data.expiresInSec).toBe(600);
  });

  it('重复签发产生新码（旧码作废语义由消费侧保证）', async () => {
    const r1 = await request(base).post('/integrations/bindcode').set('Authorization', `Bearer ${token}`);
    const r2 = await request(base).post('/integrations/bindcode').set('Authorization', `Bearer ${token}`);
    const c1 = unwrap(r1.body) as { code: string };
    const c2 = unwrap(r2.body) as { code: string };
    expect(c1.code).not.toBe(c2.code);
  });
});

describe('Integrations E2E（嵌入换票 /auth/embed）', () => {
  let app: NestFastifyApplication;
  let base: string;

  beforeAll(async () => {
    app = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), { logger: ['error'] });
    await app.init();
    await app.listen(0, '127.0.0.1');
    base = baseUrlOf(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('密钥错误 → 401', async () => {
    const res = await request(base).post('/auth/embed').send({ secret: `${EMBED_SECRET}-wrong` });
    expect(res.status).toBe(401);
  });

  it('密钥正确 → 返回嵌入账号 token 对', async () => {
    const res = await request(base).post('/auth/embed').send({ secret: EMBED_SECRET });
    expect(res.status).toBe(201);
    const data = unwrap(res.body) as { accessToken: string; refreshToken: string };
    expect(data.accessToken).toBeTruthy();
    expect(data.refreshToken).toBeTruthy();
    // 换到的 token 真能用：/auth/me 应返回嵌入账号（alice@a-dept.com）
    const me = await request(base).get('/auth/me').set('Authorization', `Bearer ${data.accessToken}`);
    expect(me.status).toBe(200);
    expect((unwrap(me.body) as { email: string }).email).toBe('alice@a-dept.com');
  });
});
