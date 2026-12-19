import { Module } from '@nestjs/common';
import { RolesPermissionsController } from './roles-permissions.controller.js';
import { RolesPermissionsService } from './roles-permissions.service.js';
import {
  RolesPermissionsAccess,
  RolesPermissionsGuard,
} from './roles-permissions-access.js';
import { RolesPermissionsAccessController } from './roles-permissions-access.controller.js';

@Module({
  controllers: [RolesPermissionsController, RolesPermissionsAccessController],
  providers: [
    RolesPermissionsService,
    RolesPermissionsAccess,
    RolesPermissionsGuard,
  ],
})
export class RolesPermissionsModule {}
