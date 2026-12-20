import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public, type Body as Payload } from '../common/http.js';
import { JoiValidationPipe } from '../common/joi-validation.pipe.js';
import { UsersService } from './users.service.js';
import {
  createUserSchema,
  googleLoginSchema,
  loginSchema,
} from './dto/create-user.dto.js';
import { appConfig } from '../config.js';

@Controller('auth')
export class LoginController {
  constructor(private readonly usersService: UsersService) {}

  @Get('google/config')
  @Public()
  googleConfig() {
    if (!appConfig.googleClientId) {
      console.error(
        'GOOGLE login configuration failed: GOOGLE_CLIENT_ID is not configured',
      );
      throw new ServiceUnavailableException('Google login is not configured');
    }
    return { clientId: appConfig.googleClientId };
  }

  @Post('login')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  login(
    @Body(new JoiValidationPipe(loginSchema)) body: Payload,
    @Req() request: Request,
  ) {
    return this.usersService.login(body, request);
  }

  @Post('google')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  googleLogin(
    @Body(new JoiValidationPipe(googleLoginSchema)) body: Payload,
    @Req() request: Request,
  ) {
    return this.usersService.googleLogin(body, request);
  }

  @Post('register')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @HttpCode(200)
  register(
    @Body(new JoiValidationPipe(createUserSchema)) body: Payload,
    @Req() request: Request,
  ) {
    return this.usersService.register(body, request);
  }

  @Post('logout')
  @HttpCode(200)
  logout(@Req() request: Request & { user: { sessionId?: string } }) {
    return this.usersService.logout(request.user.sessionId);
  }
}
