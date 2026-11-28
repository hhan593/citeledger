import { Controller, Post } from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import type { AuthedUser } from '../auth/auth.service';
import { BindCodesService } from './bind-codes.service';

/** IM 集成相关端点（登录态）：绑定码签发 */
@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly bindCodes: BindCodesService) {}

  /** 获取飞书绑定码（10 分钟一次性；同一用户重发即作废旧码） */
  @Post('bindcode')
  async issueBindCode(@CurrentUser() user: AuthedUser): Promise<{ code: string; expiresInSec: number }> {
    return this.bindCodes.issue(user.userId);
  }
}
