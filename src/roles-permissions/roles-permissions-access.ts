import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { httpError } from '../common/http.js';
import { PrismaService } from '../database/prisma.service.js';

const entity = 'roles-permissions';
const route = '/roles-permissions';

@Injectable()
export class RolesPermissionsAccess {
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
export class RolesPermissionsGuard implements CanActivate {
  constructor(private readonly access: RolesPermissionsAccess) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<Request & { user?: { id: string } }>();
    if (!request.user) {
      throw httpError(HttpStatus.UNAUTHORIZED, 'Authentication required');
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
