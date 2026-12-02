import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConsumeMessage } from 'amqplib';
import { SmartQueueWorker } from './smart-queue.worker.js';

describe('SmartQueueWorker', () => {
  const prisma = {
    goal: { updateMany: vi.fn() },
    smartOutbox: { upsert: vi.fn() },
    $transaction: vi.fn(),
  };
  const smart = { run: vi.fn() };
  const channel = { ack: vi.fn(), nack: vi.fn() };
  const message = (attempt: number) => ({
    content: Buffer.from(JSON.stringify({ goalId: 'goal-1', jobId: 'job-1', attempt })),
  }) as ConsumeMessage;
  const worker = new SmartQueueWorker(prisma as never, smart as never);

  beforeEach(() => {
    vi.clearAllMocks();
    prisma.$transaction.mockImplementation(async (callback) => callback(prisma));
    prisma.goal.updateMany.mockResolvedValue({ count: 1 });
    smart.run.mockResolvedValue(undefined);
  });

  it('acknowledges only after processing has completed', async () => {
    let finish!: () => void;
    smart.run.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    const delivery = message(0);
    const processing = worker['consume'](channel as never, delivery);
    expect(channel.ack).not.toHaveBeenCalled();
    finish();
    await processing;
    expect(channel.ack).toHaveBeenCalledWith(delivery);
  });

  it('stores the next attempt transactionally before acknowledging a failure', async () => {
    smart.run.mockRejectedValue(new Error('AI unavailable'));
    const delivery = message(0);
    await worker['consume'](channel as never, delivery);
    expect(prisma.smartOutbox.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ goalId: 'goal-1', jobId: 'job-1', attempt: 1, destination: 'work' }),
    }));
    expect(channel.ack).toHaveBeenCalledWith(delivery);
    expect(prisma.$transaction.mock.invocationCallOrder[0]).toBeLessThan(channel.ack.mock.invocationCallOrder[0]);
  });

  it('marks the last attempt failed and creates a dead-letter outbox entry', async () => {
    smart.run.mockRejectedValue(new Error('AI unavailable'));
    await worker['consume'](channel as never, message(2));
    expect(prisma.goal.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ smartStatus: 'failed', smartJobId: null }),
    }));
    expect(prisma.smartOutbox.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ attempt: 2, destination: 'dead' }),
    }));
  });

  it('does not acknowledge when recording a retry fails', async () => {
    smart.run.mockRejectedValue(new Error('AI unavailable'));
    prisma.$transaction.mockRejectedValue(new Error('database unavailable'));
    await expect(worker['consume'](channel as never, message(0))).rejects.toThrow('database unavailable');
    expect(channel.ack).not.toHaveBeenCalled();
  });

  it('rejects malformed messages to the dead-letter queue', async () => {
    const delivery = { content: Buffer.from('not json') } as ConsumeMessage;
    await worker['consume'](channel as never, delivery);
    expect(channel.nack).toHaveBeenCalledWith(delivery, false, false);
    expect(smart.run).not.toHaveBeenCalled();
  });
});
