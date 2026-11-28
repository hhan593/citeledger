import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { QaModule } from '../qa/qa.module';
import { BindCodesService } from './bind-codes.service';
import { IntegrationsController } from './integrations.controller';
import { FeishuBotService } from './feishu/feishu-bot.service';

@Module({
  imports: [AuthModule, QaModule],
  controllers: [IntegrationsController],
  providers: [BindCodesService, FeishuBotService],
  exports: [BindCodesService],
})
export class IntegrationsModule {}
