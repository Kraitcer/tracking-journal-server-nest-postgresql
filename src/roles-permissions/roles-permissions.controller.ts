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
import { RolesPermissionsGuard } from './roles-permissions-access.js';
import { RolesPermissionsService } from './roles-permissions.service.js';

@Controller('roles-permissions')
@UseGuards(RolesPermissionsGuard)
export class RolesPermissionsController {
  constructor(
    private readonly rolesPermissionsService: RolesPermissionsService,
  ) {}

  @Get('roles')
  findRoles() {
    return this.rolesPermissionsService.findRoles();
  }

  @Post('roles')
  createRole(@Body() body: Payload) {
    return this.rolesPermissionsService.createRole(body);
  }

  @Put('roles/reorder')
  reorderRoles(@Body() body: Payload) {
    return this.rolesPermissionsService.reorderRoles(body);
  }

  @Put('roles/:id')
  updateRole(@Param('id') id: string, @Body() body: Payload) {
    return this.rolesPermissionsService.updateRole(id, body);
  }

  @Delete('roles/:id')
  removeRole(@Param('id') id: string) {
    return this.rolesPermissionsService.removeRole(id);
  }

  @Get('permissions')
  findPermissions() {
    return this.rolesPermissionsService.findPermissions();
  }

  @Post('permissions')
  createPermission(@Body() body: Payload) {
    return this.rolesPermissionsService.createPermission(body);
  }

  @Put('permissions/reorder')
  reorderPermissions(@Body() body: Payload) {
    return this.rolesPermissionsService.reorderPermissions(body);
  }

  @Put('permissions/:id')
  updatePermission(@Param('id') id: string, @Body() body: Payload) {
    return this.rolesPermissionsService.updatePermission(id, body);
  }

  @Delete('permissions/:id')
  removePermission(@Param('id') id: string) {
    return this.rolesPermissionsService.removePermission(id);
  }
}
