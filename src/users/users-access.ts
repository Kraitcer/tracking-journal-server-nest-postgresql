import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { httpError } from '../common/http.js';
import { PrismaService } from '../database/prisma.service.js';

const entity = 'users';
const route = '/users';

@Injectable()
export class UsersAccess {
  constructor(private readonly prisma: PrismaService) {}

  async forUser(userId: string) {
    const assignments = await this.prisma.rolePermission.findMany({
      where: {
        role: { users: { some: { id: userId, isActive: true } } },
        permission: { entity, route, action: { in: ['read', 'write'] } },
      },
      select: { permission: { select: { action: true } } },
    });
    return {
      read: assignments.some(({ permission }) => permission.action === 'read'),
      write: assignments.some(
        ({ permission }) => permission.action === 'write',
      ),
    };
  }
}

@Injectable()
export class UsersAccessGuard implements CanActivate {
  constructor(private readonly access: UsersAccess) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: { id: string } }>();
    if (!request.user) {
      throw httpError(HttpStatus.UNAUTHORIZED, 'Authentication required');
    }

    // Keep the existing self-profile endpoint available to authenticated users.
    if (
      request.method === 'GET' &&
      typeof request.params?.id === 'string' &&
      request.path.endsWith(`/${request.params.id}`)
    ) {
      return true;
    }

    const permissions = await this.access.forUser(request.user.id);
    const allowed =
      request.method === 'GET'
        ? permissions.read
        : ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method) &&
          permissions.write;
    if (!allowed) throw httpError(HttpStatus.FORBIDDEN, 'Access denied');
    return true;
  }
}
