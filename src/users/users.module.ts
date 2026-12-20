import { Module } from '@nestjs/common';
import { LoginController } from './login.controller.js';
import { UsersAccessController } from './users-access.controller.js';
import { UsersController } from './users.controller.js';
import { UsersAccess, UsersAccessGuard } from './users-access.js';
import { UsersService } from './users.service.js';

@Module({
  controllers: [LoginController, UsersController, UsersAccessController],
  providers: [UsersService, UsersAccess, UsersAccessGuard],
})
export class UsersModule {}
