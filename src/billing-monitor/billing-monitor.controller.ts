import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import type { Body as Payload } from '../common/http.js';
import { BillingMonitorGuard } from './billing-monitor.access.js';
import { BillingMonitorService } from './billing-monitor.service.js';

@Controller('billing-monitor')
@UseGuards(BillingMonitorGuard)
export class BillingMonitorController {
  constructor(private readonly billing: BillingMonitorService) {}

  @Get()
  findMonitor() {
    return this.billing.findMonitor();
  }

  @Get('roles')
  findPricingRoles() {
    return this.billing.findPricingRoles();
  }

  @Post('sync')
  sync() {
    return this.billing.syncAiHere();
  }

  @Put('pricing-rules')
  updatePricingRules(@Body() body: Payload) {
    return this.billing.updatePricingRules(body);
  }

  @Delete('pricing-rules/:id')
  deletePricingRule(@Param('id') id: string) {
    return this.billing.deletePricingRule(id);
  }
}
