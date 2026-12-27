import { Controller, Get } from '@nestjs/common';
import { Public } from '../common/http.js';
import { BillingMonitorService } from './billing-monitor.service.js';

@Controller('pricing')
export class PublicPricingController {
  constructor(private readonly billing: BillingMonitorService) {}

  @Public()
  @Get()
  findPricing() {
    return this.billing.findPublicPricing();
  }
}
