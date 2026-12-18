import { Module } from '@nestjs/common';
import { RolesPermissionsController } from './roles-permissions.controller.js';
import { RolesPermissionsService } from './roles-permissions.service.js';

@Module({
  controllers: [RolesPermissionsController],
  providers: [RolesPermissionsService],
})
export class RolesPermissionsModule {}
