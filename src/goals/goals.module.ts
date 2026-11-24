import { Module } from '@nestjs/common';
import { GoalsController } from './goals.controller.js';
import { GoalsService } from './goals.service.js';
import { SmartSuggestionsService } from './smart-suggestions.service.js';

@Module({
  controllers: [GoalsController],
  providers: [GoalsService, SmartSuggestionsService],
})
export class GoalsModule {}
