import { Controller, Get, Req } from '@nestjs/common';
import type { Request } from 'express';
import { UsersAccess } from './users-access.js';

@Controller('users-access')
export class UsersAccessController {
  constructor(private readonly access: UsersAccess) {}

  @Get()
  getAccess(@Req() request: Request & { user: { id: string } }) {
    return this.access.forUser(request.user.id);
  }
}
