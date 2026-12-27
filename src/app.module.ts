import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { DatabaseModule } from './database/database.module.js';
import { DescriptionsModule } from './descriptions/descriptions.module.js';
import { EveningPagesModule } from './evening-pages/evening-pages.module.js';
import { FreeDaysModule } from './free-days/free-days.module.js';
import { GoalsModule } from './goals/goals.module.js';
import { HabitsModule } from './habits/habits.module.js';
import { JournalsModule } from './journals/journals.module.js';
import { MainBordModule } from './main-bord/main-bord.module.js';
import { MorningPagesModule } from './morning-pages/morning-pages.module.js';
import { PlanningNextWeekPagesModule } from './planning-next-week-pages/planning-next-week-pages.module.js';
import { ProjectsModule } from './projects/projects.module.js';
import { SubTasksModule } from './sub-tasks/sub-tasks.module.js';
import { TasksModule } from './tasks/tasks.module.js';
import { UploadsModule } from './uploads/uploads.module.js';
import { UsersModule } from './users/users.module.js';
import { AuthGuard } from './users/auth.guard.js';
import { WeekInReviewPagesModule } from './week-in-review-pages/week-in-review-pages.module.js';
import { SmartServeyModule } from './smart-servey/smart-servey.module.js';
import { RolesPermissionsModule } from './roles-permissions/roles-permissions.module.js';
import { BillingMonitorModule } from './billing-monitor/billing-monitor.module.js';
import { PublicLegalController } from './public-legal.controller.js';

@Module({
  imports: [
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 100 }]),
    DatabaseModule,
    UsersModule,
    JournalsModule,
    MainBordModule,
    HabitsModule,
    MorningPagesModule,
    EveningPagesModule,
    ProjectsModule,
    DescriptionsModule,
    UploadsModule,
    GoalsModule,
    SmartServeyModule,
    TasksModule,
    SubTasksModule,
    WeekInReviewPagesModule,
    PlanningNextWeekPagesModule,
    FreeDaysModule,
    RolesPermissionsModule,
    BillingMonitorModule,
  ],
  controllers: [AppController, PublicLegalController],
  providers: [AppService, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}
