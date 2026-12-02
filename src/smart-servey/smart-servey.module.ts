import { Module } from '@nestjs/common';
import { SmartServeyController } from './smart-servey.controller.js';
import { SmartServeyService } from './smart-servey.service.js';

@Module({
  controllers: [SmartServeyController],
  providers: [SmartServeyService],
  exports: [SmartServeyService],
})
export class SmartServeyModule {}
