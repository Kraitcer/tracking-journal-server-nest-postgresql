import {
  HttpStatus,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../database/prisma.service.js';
import { UsersAccessController } from './users-access.controller.js';
import { UsersAccess, UsersAccessGuard } from './users-access.js';
import { UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

@Injectable()
class TestAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    if (req.headers.authorization === 'Bearer test') {
      req.user = { id: 'user-1', _id: 'user-1' };
      return true;
    }
    throw new UnauthorizedException();
  }
}

describe('user management access', () => {
  let app: INestApplication;
  const findMany = vi.fn();
  const service = {
    findAll: vi.fn().mockReturnValue({ items: [], total: 0 }),
    findRoles: vi.fn().mockReturnValue([]),
    findSessions: vi.fn().mockReturnValue({ items: [], total: 0 }),
    findOne: vi.fn().mockReturnValue({ id: 'user-1' }),
    update: vi.fn().mockReturnValue({ id: 'user-2' }),
    remove: vi.fn().mockReturnValue({ id: 'user-2' }),
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [UsersController, UsersAccessController],
      providers: [
        UsersAccess,
        UsersAccessGuard,
        { provide: PrismaService, useValue: { rolePermission: { findMany } } },
        { provide: UsersService, useValue: service },
        { provide: APP_GUARD, useClass: TestAuthGuard },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    findMany.mockResolvedValue([]);
  });

  afterAll(async () => {
    await app.close();
  });

  function grant(...actions: string[]) {
    findMany.mockResolvedValue(
      actions.map((action) => ({ permission: { action } })),
    );
  }

  it('requires authentication and denies users without read access', async () => {
    await request(app.getHttpServer())
      .get('/users-access')
      .expect(HttpStatus.UNAUTHORIZED);
    await request(app.getHttpServer())
      .get('/users')
      .set('Authorization', 'Bearer test')
      .expect(HttpStatus.FORBIDDEN);
    await request(app.getHttpServer())
      .get('/users/roles')
      .set('Authorization', 'Bearer test')
      .expect(HttpStatus.FORBIDDEN);
    expect(service.findAll).not.toHaveBeenCalled();
    expect(service.findRoles).not.toHaveBeenCalled();
  });

  it('allows monitoring with read access but protects mutations', async () => {
    grant('read');
    await request(app.getHttpServer())
      .get('/users-access')
      .set('Authorization', 'Bearer test')
      .expect(200, { read: true, write: false });
    await request(app.getHttpServer())
      .get('/users?offset=0&limit=30')
      .set('Authorization', 'Bearer test')
      .expect(200);
    await request(app.getHttpServer())
      .get('/users/roles')
      .set('Authorization', 'Bearer test')
      .expect(200);
    await request(app.getHttpServer())
      .get('/users/user-2/sessions?offset=0&limit=20')
      .set('Authorization', 'Bearer test')
      .expect(200);
    await request(app.getHttpServer())
      .put('/users/user-2')
      .set('Authorization', 'Bearer test')
      .send({ isActive: false })
      .expect(HttpStatus.FORBIDDEN);
    expect(service.update).not.toHaveBeenCalled();
  });

  it('allows account changes only with write access', async () => {
    grant('read', 'write');
    await request(app.getHttpServer())
      .put('/users/user-2')
      .set('Authorization', 'Bearer test')
      .send({ isActive: false })
      .expect(200);
    expect(service.update).toHaveBeenCalledWith('user-2', {
      isActive: false,
    });
  });
});
