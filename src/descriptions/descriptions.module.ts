import { Module } from '@nestjs/common';
import { DescriptionsController } from './descriptions.controller.js';
import { DescriptionsService } from './descriptions.service.js';
import { SmartServeyModule } from '../smart-servey/smart-servey.module.js';

@Module({
  controllers: [DescriptionsController],
  imports: [SmartServeyModule],
  providers: [DescriptionsService],
})
export class DescriptionsModule {}
