import path from 'node:path';
import fs from 'node:fs/promises';
import { HttpStatus } from '@nestjs/common';
import { jwtVerify, SignJWT } from 'jose';
import { httpError } from '../common/http.js';
import { appConfig, getJwtSecret } from '../config.js';

const UPLOADS_MARKER = '/uploads/';
const uploadTokenIssuer = 'tracking-journal';
const uploadTokenAudience = 'tracking-journal-upload';

export function sanitizeUserId(value: unknown): string {
  if (typeof value !== 'string') return 'anonymous';
  const trimmed = value.trim();
  if (!trimmed) return 'anonymous';
  // Keep folder names predictable and traversal-safe.
  return trimmed.replace(/[^a-zA-Z0-9_-]/g, '_');
}

type UploadReference = { userId: string; filename: string };

function parseUploadReference(value: string): UploadReference | null {
  const normalized = value.replace(/\\/g, '/');
  const index = normalized.toLowerCase().lastIndexOf(UPLOADS_MARKER);
  if (index === -1) return null;

  const relative = normalized
    .slice(index + UPLOADS_MARKER.length)
    .split(/[?#]/)[0]
    .replace(/^\/+/, '');
  const parts = relative.split('/');
  if (
    parts.length !== 2 ||
    !parts[0] ||
    !parts[1] ||
    sanitizeUserId(parts[0]) !== parts[0] ||
    path.basename(parts[1]) !== parts[1]
  ) {
    return null;
  }
  return { userId: parts[0], filename: parts[1] };
}

async function mapUploadReferences(
  value: unknown,
  transform: (url: string) => string | Promise<string>,
): Promise<unknown> {
  if (Array.isArray(value)) {
    return await Promise.all(
      value.map((item) => mapUploadReferences(item, transform)),
    );
  }
  if (!value || typeof value !== 'object') return value;

  const entries = await Promise.all(
    Object.entries(value).map(async ([key, nested]) => [
      key,
      (key === 'url' || key === 'src') && typeof nested === 'string'
        ? await transform(nested)
        : await mapUploadReferences(nested, transform),
    ]),
  );
  return Object.fromEntries(entries);
}

export async function normalizeUploadReferences<T>(
  value: T,
  ownerId: string,
): Promise<T> {
  return (await mapUploadReferences(value, (url) => {
    const reference = parseUploadReference(url);
    if (!reference) return url;
    if (reference.userId !== sanitizeUserId(ownerId)) {
      throw httpError(HttpStatus.FORBIDDEN, 'Access denied');
    }
    return `${UPLOADS_MARKER}${reference.userId}/${reference.filename}`;
  })) as T;
}

export async function createUploadAccessToken(
  userId: string,
  filename: string,
): Promise<string> {
  return new SignJWT({ filename })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(uploadTokenIssuer)
    .setAudience(uploadTokenAudience)
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(getJwtSecret());
}

export async function verifyUploadAccessToken(
  token: string,
  userId: string,
  filename: string,
): Promise<boolean> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      issuer: uploadTokenIssuer,
      audience: uploadTokenAudience,
    });
    return payload.sub === userId && payload.filename === filename;
  } catch {
    return false;
  }
}

export async function signUploadReferences<T>(
  value: T,
  ownerId: string,
  origin: string,
): Promise<T> {
  return (await mapUploadReferences(value, async (url) => {
    const reference = parseUploadReference(url);
    if (!reference || reference.userId !== sanitizeUserId(ownerId)) {
      return url;
    }
    const token = await createUploadAccessToken(
      reference.userId,
      reference.filename,
    );
    return `${origin.replace(/\/$/, '')}/api/uploads/${encodeURIComponent(reference.userId)}/${encodeURIComponent(reference.filename)}?token=${encodeURIComponent(token)}`;
  })) as T;
}

function extractUploadsRelativePath(rawValue: unknown): string | null {
  if (typeof rawValue !== 'string') return null;

  const normalized = rawValue.replace(/\\/g, '/');
  const index = normalized.toLowerCase().indexOf(UPLOADS_MARKER);
  if (index === -1) return null;

  const relative = normalized
    .slice(index + UPLOADS_MARKER.length)
    .split('?')[0]
    .split('#')[0]
    .replace(/^\/+/, '');
  return relative || null;
}

function collectUploadPaths(value: unknown, collector: Set<string>): void {
  if (typeof value === 'string') {
    const relative = extractUploadsRelativePath(value);
    if (relative) collector.add(relative);
  } else if (Array.isArray(value)) {
    value.forEach((item) => collectUploadPaths(item, collector));
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach((nested) =>
      collectUploadPaths(nested, collector),
    );
  }
}

function resolveSafeUploadPath(relativePath: string): string | null {
  const root = appConfig.uploadsDir;
  const absolute = path.resolve(root, path.normalize(relativePath));
  const rootWithSeparator = root.endsWith(path.sep) ? root : root + path.sep;
  return absolute.startsWith(rootWithSeparator) ? absolute : null;
}

export async function deleteImagesReferencedBy(bodies: unknown[]) {
  const relativePaths = new Set<string>();
  bodies.forEach((body) => collectUploadPaths(body, relativePaths));

  await Promise.all(
    [...relativePaths].map(async (relativePath) => {
      const absolutePath = resolveSafeUploadPath(relativePath);
      if (!absolutePath) return;
      try {
        await fs.unlink(absolutePath);
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
          console.error('Failed to delete image file:', absolutePath, error);
        }
      }
    }),
  );
}
