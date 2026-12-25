import 'dotenv/config';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getAiServiceToken } from './config.js';
import { DatabaseModule } from './database/database.module.js';
import { SmartServeyModule } from './smart-servey/smart-servey.module.js';
import { SmartQueueWorker } from './smart-servey/smart-queue.worker.js';
import { BillingMonitorModule } from './billing-monitor/billing-monitor.module.js';

@Module({
  imports: [DatabaseModule, SmartServeyModule, BillingMonitorModule],
})
class SmartWorkerModule {}

getAiServiceToken();
const app = await NestFactory.createApplicationContext(SmartWorkerModule);
app.enableShutdownHooks();
