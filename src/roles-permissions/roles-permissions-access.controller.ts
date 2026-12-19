import { Controller, Get, Req } from '@nestjs/common';
import type { Request } from 'express';
import { RolesPermissionsAccess } from './roles-permissions-access.js';

@Controller('role-access')
export class RolesPermissionsAccessController {
  constructor(private readonly access: RolesPermissionsAccess) {}

  @Get()
  getAccess(@Req() request: Request & { user: { id: string } }) {
    return this.access.forUser(request.user.id);
  }
}
