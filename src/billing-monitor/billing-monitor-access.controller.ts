import { Controller, Get, Req } from '@nestjs/common';
import type { Request } from 'express';
import { BillingMonitorAccess } from './billing-monitor.access.js';

@Controller('billing-access')
export class BillingMonitorAccessController {
  constructor(private readonly access: BillingMonitorAccess) {}

  @Get()
  getAccess(@Req() request: Request & { user: { id: string } }) {
    return this.access.forUser(request.user.id);
  }
}
