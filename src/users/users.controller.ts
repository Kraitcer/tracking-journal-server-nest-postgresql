import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { Body as Payload } from '../common/http.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import { paginationSchema } from './dto/pagination.dto.js';
import { updateUserSchema } from './dto/update-user.dto.js';
import { UsersAccessGuard } from './users-access.js';
import { UsersService } from './users.service.js';

@Controller('users')
@UseGuards(UsersAccessGuard)
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  findAll(@Query(new JoiValidationPipe(paginationSchema)) query: Payload) {
    return this.usersService.findAll(query.offset, query.limit);
  }

  @Get('roles')
  findRoles() {
    return this.usersService.findRoles();
  }

  @Put('reorder')
  reorder(@Body() body: Payload) {
    return this.usersService.reorder(body);
  }

  @Get(':id/sessions')
  findSessions(
    @Param('id') id: string,
    @Query(new JoiValidationPipe(paginationSchema)) query: Payload,
  ) {
    return this.usersService.findSessions(id, query.offset, query.limit);
  }

  @Put(':id')
  update(
    @Param('id') id: string,
    @Body(new JoiValidationPipe(updateUserSchema)) body: Payload,
  ) {
    return this.usersService.update(id, body);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.usersService.remove(id);
  }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.usersService.findOne(id);
  }
}
