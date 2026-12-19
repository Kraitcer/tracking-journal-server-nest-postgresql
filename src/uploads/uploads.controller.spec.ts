import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { StreamableFile } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as config from '../config.js';
import { UploadsController } from './uploads.controller.js';
import {
  normalizeUploadReferences,
  createUploadAccessToken,
  signUploadReferences,
  verifyUploadAccessToken,
} from './upload-files.js';

const uploadSecret = new TextEncoder().encode(
  'upload-test-secret-that-has-more-than-32-bytes',
);

describe('UploadsController', () => {
  let directory: string;
  let controller: UploadsController;
  const originalUploadsDir = config.appConfig.uploadsDir;
  const request = {
    user: { id: 'user/1' },
    protocol: 'https',
    get: () => 'api.example.test',
  } as never;

  beforeEach(async () => {
    vi.spyOn(config, 'getJwtSecret').mockReturnValue(uploadSecret);
    directory = await mkdtemp(
      path.join(os.tmpdir(), 'tracking-journal-upload-'),
    );
    config.appConfig.uploadsDir = directory;
    controller = new UploadsController();
  });

  afterEach(async () => {
    config.appConfig.uploadsDir = originalUploadsDir;
    await rm(directory, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('returns a user-scoped URL for a valid raster image', async () => {
    const filePath = path.join(directory, 'image.png');
    await writeFile(
      filePath,
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/kQAAAABJRU5ErkJggg==',
        'base64',
      ),
    );

    const result = await controller.upload(
      {
        path: filePath,
        mimetype: 'image/png',
        filename: 'random.png',
      } as Express.Multer.File,
      request,
    );
    const url = new URL(result.url);
    const token = url.searchParams.get('token') ?? '';

    expect(url.origin).toBe('https://api.example.test');
    expect(url.pathname).toBe('/api/uploads/user_1/random.png');
    await expect(
      verifyUploadAccessToken(token, 'user_1', 'random.png'),
    ).resolves.toBe(true);
    await expect(
      verifyUploadAccessToken(token, 'another-user', 'random.png'),
    ).resolves.toBe(false);
    expect(result.filename).toBe('user_1/random.png');
  });

  it('rejects content that only claims to be an image and removes it', async () => {
    const filePath = path.join(directory, 'spoofed.png');
    await writeFile(filePath, '<svg xmlns="http://www.w3.org/2000/svg"></svg>');

    await expect(
      controller.upload(
        {
          path: filePath,
          mimetype: 'image/png',
          filename: 'random.png',
        } as Express.Multer.File,
        request,
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(readFile(filePath)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it("refuses to delete another user's upload directory", async () => {
    await expect(
      controller.removeForUser('other-user', 'image.png', request),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('stores image references without expiring signatures and signs them for reads', async () => {
    const body = {
      blocks: [
        {
          type: 'image',
          props: { url: 'https://api.example.test/uploads/user_1/random.png' },
        },
        {
          type: 'image',
          props: {
            url: 'https://api.example.test/api/uploads/user_1/random.png?token=old',
          },
        },
      ],
    };

    const normalized = await normalizeUploadReferences(body, 'user/1');
    expect(normalized.blocks.map((block) => block.props.url)).toEqual([
      '/uploads/user_1/random.png',
      '/uploads/user_1/random.png',
    ]);

    const signed = await signUploadReferences(
      normalized,
      'user/1',
      'https://api.example.test',
    );
    const url = new URL(signed.blocks[0].props.url);
    const token = url.searchParams.get('token') ?? '';
    expect(url.pathname).toBe('/api/uploads/user_1/random.png');
    expect(new URL(signed.blocks[1].props.url).searchParams.has('token')).toBe(
      true,
    );
    await expect(
      verifyUploadAccessToken(token, 'user_1', 'random.png'),
    ).resolves.toBe(true);
  });

  it('serves an image only with a valid user-and-file-scoped token', async () => {
    const userDirectory = path.join(directory, 'user_1');
    await mkdir(userDirectory);
    await writeFile(
      path.join(userDirectory, 'random.png'),
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/kQAAAABJRU5ErkJggg==',
        'base64',
      ),
    );
    const token = await createUploadAccessToken('user_1', 'random.png');
    const response = { setHeader: vi.fn() };
    const stream = await controller.get(
      'user_1',
      'random.png',
      token,
      response as never,
    );

    expect(stream).toBeInstanceOf(StreamableFile);
    expect(response.setHeader).toHaveBeenCalledWith(
      'X-Content-Type-Options',
      'nosniff',
    );
    expect(response.setHeader).toHaveBeenCalledWith(
      'Cache-Control',
      'private, max-age=300',
    );
    stream.getStream().destroy();
    await expect(
      controller.get('user_1', 'random.png', undefined, response as never),
    ).rejects.toMatchObject({ status: 401 });
  });

  it("rejects a description that references another user's image", async () => {
    await expect(
      normalizeUploadReferences(
        { type: 'image', url: '/uploads/another-user/random.png' },
        'user/1',
      ),
    ).rejects.toMatchObject({ status: 403 });
  });
});
