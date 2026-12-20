import { HttpStatus, Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { OAuth2Client, type TokenPayload } from 'google-auth-library';
import type { Request } from 'express';
import { SignJWT } from 'jose';
import { appConfig, getJwtSecret } from '../config.js';
import { type Body, httpError, joiValidate } from '../common/http.js';
import { PrismaService } from '../database/prisma.service.js';
import { reorderUsersSchema } from './dto/reorder-users.dto.js';

const NOT_FOUND = 'User not found';
const TOKEN_ISSUER = 'tracking-journal';
const TOKEN_AUDIENCE = 'tracking-journal-api';
const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const ONLINE_WINDOW_MS = 5 * 60 * 1000;

function isBcryptHash(value: unknown): value is string {
  return typeof value === 'string' && /^\$2[aby]\$\d{2}\$/.test(value);
}

function normalizeName(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function getDevice(userAgent: string | undefined): string {
  if (!userAgent) return 'Неизвестное устройство';
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Chrome\//.test(userAgent)
      ? 'Chrome'
      : /Firefox\//.test(userAgent)
        ? 'Firefox'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : 'Браузер';
  const platform = /Windows/.test(userAgent)
    ? 'Windows'
    : /Mac OS/.test(userAgent)
      ? 'macOS'
      : /Android/.test(userAgent)
        ? 'Android'
        : /iPhone|iPad/.test(userAgent)
          ? 'iOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : 'устройство';
  return `${browser} · ${platform}`;
}

@Injectable()
export class UsersService {
  private readonly googleClient = appConfig.googleClientId
    ? new OAuth2Client(appConfig.googleClientId)
    : null;

  constructor(private readonly prisma: PrismaService) {}

  private async createSession(
    user: { id: string },
    request: Request,
  ): Promise<{ token: string; expiresAt: Date }> {
    const userAgent = request.get('user-agent')?.slice(0, 512) ?? null;
    const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS);
    const session = await this.prisma.userSession.create({
      data: {
        userId: user.id,
        device: getDevice(userAgent ?? undefined),
        userAgent,
        ipAddress: request.ip?.slice(0, 64) ?? null,
        expiresAt,
      },
      select: { id: true },
    });
    await this.prisma.user.update({
      where: { id: user.id },
      data: { online: true },
    });
    const token = await new SignJWT({ _id: user.id, sid: session.id })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(TOKEN_ISSUER)
      .setAudience(TOKEN_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('30d')
      .sign(getJwtSecret());
    return { token, expiresAt };
  }

  async findAll(offset: number, limit: number) {
    const [users, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          isActive: true,
          online: true,
          profileName: true,
          authProvider: true,
          role: true,
          assignedRole: { select: { name: true } },
        },
        orderBy: [
          { sortOrder: 'asc' },
          { firstName: 'asc' },
          { lastName: 'asc' },
          { id: 'asc' },
        ],
        skip: offset,
        take: limit,
      }),
      this.prisma.user.count(),
    ]);

    const cutoff = new Date(Date.now() - ONLINE_WINDOW_MS);
    const activeSessions = users.length
      ? await this.prisma.userSession.findMany({
          where: {
            userId: { in: users.map(({ id }) => id) },
            endedAt: null,
            expiresAt: { gt: new Date() },
            lastActivityAt: { gte: cutoff },
          },
          select: { userId: true },
          distinct: ['userId'],
        })
      : [];
    const onlineIds = new Set(activeSessions.map(({ userId }) => userId));

    await Promise.all(
      users.map(({ id, online }) => {
        const actualOnline = onlineIds.has(id);
        return online === actualOnline
          ? Promise.resolve()
          : this.prisma.user.update({
              where: { id },
              data: { online: actualOnline },
            });
      }),
    );

    return {
      items: users.map((user) => ({
        ...user,
        online: onlineIds.has(user.id),
      })),
      total,
      offset,
      limit,
    };
  }

  async findSessions(userId: string, offset: number, limit: number) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });
    if (!user) throw httpError(HttpStatus.NOT_FOUND, NOT_FOUND);
    const [items, total] = await this.prisma.$transaction([
      this.prisma.userSession.findMany({
        where: { userId },
        select: {
          id: true,
          device: true,
          userAgent: true,
          ipAddress: true,
          createdAt: true,
          lastActivityAt: true,
          expiresAt: true,
          endedAt: true,
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: offset,
        take: limit,
      }),
      this.prisma.userSession.count({ where: { userId } }),
    ]);
    return { items, total, offset, limit };
  }

  findRoles() {
    return this.prisma.role.findMany({
      select: { id: true, name: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async reorder(body: Body) {
    const ids: string[] = joiValidate(reorderUsersSchema, body).ids;
    const existingUsers = await this.prisma.user.findMany({
      select: { id: true },
      orderBy: [
        { sortOrder: 'asc' },
        { firstName: 'asc' },
        { lastName: 'asc' },
        { id: 'asc' },
      ],
    });
    const requestedIds = new Set(ids);
    const existingIds = new Set(existingUsers.map(({ id }) => id));
    if (
      ids.length > existingUsers.length ||
      ids.some((id) => !existingIds.has(id))
    ) {
      throw httpError(
        HttpStatus.BAD_REQUEST,
        'Order contains an unknown user',
      );
    }

    const reorderedIds = [
      ...ids,
      ...existingUsers
        .filter(({ id }) => !requestedIds.has(id))
        .map(({ id }) => id),
    ];
    await this.prisma.$transaction(
      reorderedIds.map((id, sortOrder) =>
        this.prisma.user.update({ where: { id }, data: { sortOrder } }),
      ),
    );
    return { message: 'Users reordered' };
  }

  async findOne(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        isActive: true,
        online: true,
        profileName: true,
        authProvider: true,
        googleId: true,
        role: true,
      },
    });
    if (!user) throw httpError(HttpStatus.NOT_FOUND, NOT_FOUND);
    return user;
  }

  async register(body: Body, request: Request) {
    const hashedPassword = await bcrypt.hash(body.password, 10);
    const sortOrder = await this.nextUserSortOrder();
    const user = await this.prisma.user.create({
      data: {
        firstName: body.firstName,
        lastName: body.lastName,
        profileName: body.profileName,
        password: hashedPassword,
        email: body.email,
        authProvider: 'local',
        sortOrder,
      },
    });
    const { token } = await this.createSession(user, request);
    const { id, email, firstName, lastName, profileName, isActive, role } = user;
    return {
      user: {
        id,
        email,
        firstName,
        lastName,
        profileName,
        isActive,
        online: true,
        role,
      },
      token,
    };
  }

  async update(id: string, body: Body) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw httpError(HttpStatus.NOT_FOUND, NOT_FOUND);
    const updatedUser = await this.prisma.user.update({
      where: { id },
      data: {
        ...(body.firstName !== undefined ? { firstName: body.firstName } : {}),
        ...(body.lastName !== undefined ? { lastName: body.lastName } : {}),
        ...(body.profileName !== undefined
          ? { profileName: body.profileName }
          : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
        ...(body.role !== undefined ? { role: body.role } : {}),
        ...(body.isActive === false ? { online: false } : {}),
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        isActive: true,
        online: true,
        profileName: true,
        authProvider: true,
        role: true,
        assignedRole: { select: { name: true } },
      },
    });
    if (body.isActive === false) {
      await this.prisma.userSession.updateMany({
        where: { userId: id, endedAt: null },
        data: { endedAt: new Date() },
      });
    }
    return updatedUser;
  }

  async remove(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        isActive: true,
        online: true,
        profileName: true,
        authProvider: true,
        googleId: true,
        role: true,
      },
    });
    if (!user) throw httpError(HttpStatus.NOT_FOUND, NOT_FOUND);
    await this.prisma.user.delete({ where: { id } });
    return user;
  }

  async login(body: Body, request: Request) {
    const user = await this.prisma.user.findUnique({
      where: { email: body.email },
    });
    if (!user) {
      throw httpError(HttpStatus.BAD_REQUEST, 'invalid email or password');
    }

    const validPassword =
      typeof user.password === 'string' &&
      isBcryptHash(user.password) &&
      (await bcrypt.compare(body.password, user.password));

    if (!validPassword) {
      throw httpError(HttpStatus.BAD_REQUEST, 'invalid email or password');
    }
    if (!user.isActive) {
      throw httpError(HttpStatus.UNAUTHORIZED, 'Account is inactive');
    }

    const { token } = await this.createSession(user, request);
    const { id, email, firstName, lastName, isActive, role } = user;
    return {
      user: { id, email, firstName, lastName, isActive, online: true, role },
      token,
    };
  }

  async googleLogin(body: Body, request: Request) {
    if (!this.googleClient || !appConfig.googleClientId) {
      console.error('GOOGLE login failed: googleClientId is not configured');
      throw httpError(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'Google login is not configured',
      );
    }

    let payload: TokenPayload | undefined;
    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken: body.idToken,
        audience: appConfig.googleClientId,
      });
      payload = ticket.getPayload();
    } catch (err) {
      console.error('GOOGLE login error', err);
      throw httpError(HttpStatus.UNAUTHORIZED, 'Invalid Google token');
    }
    if (!payload) {
      throw httpError(HttpStatus.UNAUTHORIZED, 'Invalid Google token payload');
    }

    const googleId = payload.sub;
    const email = (payload.email || '').toLowerCase();
    if (!googleId || !email || !payload.email_verified) {
      throw httpError(
        HttpStatus.UNAUTHORIZED,
        'Google account email is not verified',
      );
    }

    let user =
      (await this.prisma.user.findUnique({ where: { googleId } })) ??
      (await this.prisma.user.findUnique({ where: { email } }));

    if (user && !user.isActive) {
      throw httpError(HttpStatus.UNAUTHORIZED, 'Account is inactive');
    }

    const firstName = normalizeName(
      payload.given_name || payload.name,
      'Google',
    );
    const lastName = normalizeName(payload.family_name, 'User');

    if (!user) {
      const sortOrder = await this.nextUserSortOrder();
      user = await this.prisma.user.create({
        data: {
          email,
          firstName,
          lastName,
          profileName: normalizeName(payload.name, 'Google User'),
          authProvider: 'google',
          googleId,
          sortOrder,
        },
      });
    } else {
      user = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          email,
          firstName: normalizeName(user.firstName, firstName),
          lastName: normalizeName(user.lastName, lastName),
          authProvider: 'google',
          googleId,
        },
      });
    }

    const { token } = await this.createSession(user, request);
    return {
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        isActive: user.isActive,
        online: true,
        role: user.role,
      },
      token,
    };
  }

  async logout(sessionId: string | undefined) {
    if (!sessionId) return { message: 'Logged out' };
    const session = await this.prisma.userSession.findUnique({
      where: { id: sessionId },
      select: { id: true, userId: true },
    });
    if (!session) return { message: 'Logged out' };

    await this.prisma.userSession.updateMany({
      where: { id: sessionId, endedAt: null },
      data: { endedAt: new Date() },
    });
    const cutoff = new Date(Date.now() - ONLINE_WINDOW_MS);
    const remaining = await this.prisma.userSession.count({
      where: {
        userId: session.userId,
        id: { not: sessionId },
        endedAt: null,
        expiresAt: { gt: new Date() },
        lastActivityAt: { gte: cutoff },
      },
    });
    if (!remaining) {
      await this.prisma.user.update({
        where: { id: session.userId },
        data: { online: false },
      });
    }
    return { message: 'Logged out' };
  }

  private async nextUserSortOrder(): Promise<number> {
    const lastUser = await this.prisma.user.aggregate({
      _max: { sortOrder: true },
    });
    return (lastUser._max.sortOrder ?? -1) + 1;
  }
}
