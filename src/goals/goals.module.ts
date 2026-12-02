import { Module } from '@nestjs/common';
import { GoalsController } from './goals.controller.js';
import { GoalsService } from './goals.service.js';
import { SmartServeyModule } from '../smart-servey/smart-servey.module.js';

@Module({
  controllers: [GoalsController],
  imports: [SmartServeyModule],
  providers: [GoalsService],
})
export class GoalsModule {}
