import { Module } from '@nestjs/common';
import { BillingMonitorController } from './billing-monitor.controller.js';
import {
  BillingMonitorAccess,
  BillingMonitorGuard,
} from './billing-monitor.access.js';
import { BillingMonitorService } from './billing-monitor.service.js';
import { BillingMonitorAccessController } from './billing-monitor-access.controller.js';
import { PublicPricingController } from './public-pricing.controller.js';

@Module({
  controllers: [BillingMonitorController, BillingMonitorAccessController, PublicPricingController],
  providers: [
    BillingMonitorService,
    BillingMonitorAccess,
    BillingMonitorGuard,
  ],
  exports: [BillingMonitorService],
})
export class BillingMonitorModule {}
