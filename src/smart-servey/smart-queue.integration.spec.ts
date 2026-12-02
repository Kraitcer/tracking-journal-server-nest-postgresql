import { createServer, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import * as amqp from 'amqplib';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { appConfig } from '../config.js';
import { PrismaService } from '../database/prisma.service.js';
import { initialCriteria } from './smart-servey.js';
import { SmartServeyService } from './smart-servey.service.js';
import { SmartQueueWorker } from './smart-queue.worker.js';

describe.skipIf(process.env.SMART_QUEUE_INTEGRATION !== '1')('SMART queue integration (disposable services only)', () => {
  let prisma: PrismaService;
  let smart: SmartServeyService;
  let worker: SmartQueueWorker;
  const projectId = randomUUID();
  const goalId = randomUUID();
  const originalAiUrl = appConfig.aiServiceUrl;
  let server: Server;
  let requests = 0;
  let alwaysFail = false;

  beforeAll(async () => {
    if (!appConfig.rabbitmqUrl) throw new Error('RABBITMQ_URL is required');
    prisma = new PrismaService();
    smart = new SmartServeyService(prisma);
    worker = new SmartQueueWorker(prisma, smart);
    await prisma.onModuleInit();
    server = createServer((_request, response) => {
      requests++;
      if (requests === 1 || alwaysFail) {
        response.writeHead(503).end();
      } else {
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify({ blocks: [{ type: 'paragraph', text: JSON.stringify(initialCriteria()) }] }));
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('AI test server has no TCP address');
    appConfig.aiServiceUrl = `http://127.0.0.1:${address.port}`;
    await prisma.project.create({ data: { id: projectId, projectName: 'Integration project' } });
    await prisma.goal.create({ data: { id: goalId, currentProjectID: projectId, goalName: 'Integration goal' } });
  });

  afterAll(async () => {
    if (worker) await worker.onModuleDestroy();
    if (prisma) {
      await prisma.goal.deleteMany({ where: { id: goalId } });
      await prisma.project.deleteMany({ where: { id: projectId } });
      await prisma.onModuleDestroy();
    }
    appConfig.aiServiceUrl = originalAiUrl;
    if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  it('rolls back the job state when writing its outbox entry fails', async () => {
    const before = await prisma.goal.findUniqueOrThrow({ where: { id: goalId } });
    const enqueue = vi.spyOn(smart, 'enqueue').mockRejectedValueOnce(new Error('outbox unavailable'));
    try {
      await expect(smart.queue(goalId)).rejects.toThrow('outbox unavailable');
    } finally {
      enqueue.mockRestore();
    }
    const after = await prisma.goal.findUniqueOrThrow({ where: { id: goalId } });
    expect(after.smartStatus).toBe(before.smartStatus);
    expect(after.smartJobId).toBe(before.smartJobId);
    expect(await prisma.smartOutbox.count({ where: { goalId } })).toBe(0);
  });

  it('starts the built worker as a separate NestJS process', async () => {
    const child = spawn(process.execPath, ['dist/smart-worker.js'], {
      env: { ...process.env, AI_SERVICE_URL: appConfig.aiServiceUrl },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const closed = new Promise<void>((resolve) => child.once('close', () => resolve()));
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Worker did not connect in time')), 15_000);
        let output = '';
        child.stdout.on('data', (data: Buffer) => {
          output += data.toString();
          if (output.includes('SMART worker connected')) {
            clearTimeout(timer);
            resolve();
          }
        });
        child.once('error', (error) => { clearTimeout(timer); reject(error); });
        child.once('exit', () => { clearTimeout(timer); reject(new Error('Worker exited before connecting')); });
      });
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await closed;
    }
  }, 20_000);

  it('coalesces older jobs and retries an AI failure before storing a result', async () => {
    await smart.queue(goalId);
    await smart.queue(goalId);
    expect(await prisma.smartOutbox.count({ where: { goalId } })).toBe(2);
    worker.onModuleInit();
    const deadline = Date.now() + 30_000;
    let status = 'pending';
    while (status === 'pending' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      const goal = await prisma.goal.findUniqueOrThrow({ where: { id: goalId } });
      status = goal.smartStatus;
    }
    expect(status).toBe('idle');
    expect(requests).toBe(2);
    expect(await prisma.smartServey.count({ where: { goal_id: goalId } })).toBe(1);
    expect(await prisma.smartOutbox.count({ where: { goalId, attempt: 1, destination: 'work', sentAt: { not: null } } })).toBe(1);
  }, 40_000);

  it('marks exhausted attempts failed and delivers them to the dead-letter queue', async () => {
    alwaysFail = true;
    await smart.queue(goalId);
    const deadline = Date.now() + 35_000;
    let deadLetterSent = false;
    while (!deadLetterSent && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      deadLetterSent = (await prisma.smartOutbox.count({
        where: { goalId, destination: 'dead', sentAt: { not: null } },
      })) > 0;
    }
    expect(deadLetterSent).toBe(true);
    expect((await prisma.goal.findUniqueOrThrow({ where: { id: goalId } })).smartStatus).toBe('failed');
    expect(await prisma.smartServey.count({ where: { goal_id: goalId } })).toBe(1);
    const connection = await amqp.connect(appConfig.rabbitmqUrl);
    try {
      const channel = await connection.createChannel();
      const delivery = await channel.get('smart.analysis.dead', { noAck: false });
      expect(delivery).toBeTruthy();
      if (!delivery) throw new Error('Dead-letter message is missing');
      expect(JSON.parse(delivery.content.toString())).toMatchObject({ goalId, attempt: 2 });
      channel.ack(delivery);
    } finally {
      await connection.close();
    }
  }, 45_000);
});
