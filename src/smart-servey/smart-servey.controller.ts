import { Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { SmartServeyService } from './smart-servey.service.js';

type AuthenticatedRequest = Request & { user: { _id: string } };

@Controller('smart-servey')
export class SmartServeyController {
  constructor(private readonly surveys: SmartServeyService) {}

  @Get(':goalId')
  latest(@Param('goalId') goalId: string, @Req() req: AuthenticatedRequest) {
    return this.surveys.latest(goalId, req.user._id);
  }

  @Get(':goalId/history')
  history(@Param('goalId') goalId: string, @Req() req: AuthenticatedRequest) {
    return this.surveys.history(goalId, req.user._id);
  }

  @Get(':goalId/status')
  status(@Param('goalId') goalId: string, @Req() req: AuthenticatedRequest) {
    return this.surveys.status(goalId, req.user._id);
  }

  @Post(':goalId/generate')
  @HttpCode(202)
  generate(@Param('goalId') goalId: string, @Req() req: AuthenticatedRequest) {
    return this.surveys.regenerate(goalId, req.user._id);
  }
}
