import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appConfig } from '../config.js';
import { initialCriteria } from './smart-servey.js';
import { SmartServeyService } from './smart-servey.service.js';

describe('SmartServeyService', () => {
  const goal = {
    id: 'goal-1',
    goalName: 'Read',
    dueDate: '2026-12-01',
    currentProjectID: 'project-1',
    smartJobId: 'job-1',
    smartStatus: 'pending',
    smartStartedAt: new Date(),
    smartContentVersion: 'version-1',
    smartError: null,
  };
  const prisma = {
    goal: { findUnique: vi.fn(), findMany: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    project: { findUnique: vi.fn(), findFirst: vi.fn() },
    task: { findMany: vi.fn() },
    subTask: { findMany: vi.fn() },
    description: { findMany: vi.fn() },
    smartServey: { create: vi.fn(), findFirst: vi.fn(), findMany: vi.fn() },
    smartOutbox: { create: vi.fn(), findFirst: vi.fn() },
    $transaction: vi.fn(),
  };
  const fetchMock = vi.fn();
  const originalUrl = appConfig.aiServiceUrl;
  const originalAiServiceToken = appConfig.aiServiceToken;
  const originalTimeout = appConfig.aiRequestTimeoutMs;
  const originalRabbitUrl = appConfig.rabbitmqUrl;
  let service: SmartServeyService;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', fetchMock);
    appConfig.aiServiceUrl = 'http://ai:8000';
    appConfig.aiServiceToken = 'test-ai-service-token-at-least-32-bytes';
    appConfig.aiRequestTimeoutMs = 1000;
    appConfig.rabbitmqUrl = '';
    prisma.goal.findUnique.mockResolvedValue(goal);
    prisma.goal.findMany.mockResolvedValue([{ goalName: 'Other', status: 'done', priority: 1 }]);
    prisma.goal.updateMany.mockResolvedValue({ count: 1 });
    prisma.project.findUnique.mockResolvedValue({ projectName: 'Books' });
    prisma.project.findFirst.mockResolvedValue({ id: 'project-1' });
    prisma.task.findMany.mockResolvedValue([{ id: 'task-1', taskName: 'Choose', status: 'onHold' }]);
    prisma.subTask.findMany.mockResolvedValue([{ id: 'sub-1', task_id: 'task-1', subTaskName: 'List', status: 'competed' }]);
    prisma.description.findMany.mockResolvedValue([
      { entity: 'goal', entity_id: 'goal-1', body: [{ content: [{ text: 'Learn literature' }] }] },
    ]);
    prisma.$transaction.mockImplementation(async (callback) => callback(prisma));
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ blocks: [{ type: 'paragraph', text: JSON.stringify(initialCriteria()) }] }),
    });
    service = new SmartServeyService(prisma as never);
  });

  afterEach(() => {
    appConfig.aiServiceUrl = originalUrl;
    appConfig.aiServiceToken = originalAiServiceToken;
    appConfig.aiRequestTimeoutMs = originalTimeout;
    appConfig.rabbitmqUrl = originalRabbitUrl;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('sends all context and stores all five validated criteria in history', async () => {
    service.generateForNewGoal('goal-1', 'job-1');
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(
      'Bearer test-ai-service-token-at-least-32-bytes',
    );
    const request = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(request.question.length).toBeLessThanOrEqual(4000);
    expect(request.question).toContain('Actionable');
    expect(request.question).toContain('never invent numbers');
    expect(request.web_search).toBe(false);
    expect(JSON.parse(request.records[0].text)).toMatchObject({
      goal: { name: 'Read', description: 'Learn literature', dueDate: '2026-12-01' },
      otherGoals: [{ goalName: 'Other' }],
      tasks: [{ name: 'Choose', completed: false, subTasks: [{ name: 'List', completed: true }] }],
    });
    expect(prisma.smartServey.create).toHaveBeenCalledWith({
      data: { goal_id: 'goal-1', sourceVersion: 'version-1', ...initialCriteria() },
    });
    expect(prisma.goal.updateMany).toHaveBeenCalledWith({
      where: { id: 'goal-1', smartJobId: 'job-1', smartStatus: 'pending' },
      data: { smartStatus: 'idle', smartJobId: null, smartError: null },
    });
  });

  it('rejects invalid AI scores and exposes a failed job without storing it', async () => {
    const invalid = initialCriteria();
    invalid.specific.score = 11;
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ blocks: [{ type: 'paragraph', text: JSON.stringify(invalid) }] }),
    });
    service.runInBackground('goal-1', 'job-1');
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(prisma.smartServey.create).not.toHaveBeenCalled();
    expect(prisma.goal.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ smartStatus: 'failed', smartError: expect.any(String) }),
    }));
  });

  it('does not save a result superseded by a newer job', async () => {
    prisma.goal.updateMany.mockResolvedValue({ count: 0 });
    service.runInBackground('goal-1', 'job-1');
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(prisma.smartServey.create).not.toHaveBeenCalled();
  });

  it('coalesces jobs for the same goal before contacting AI', async () => {
    service.runInBackground('goal-1', 'old-job');
    service.runInBackground('goal-1', 'job-1');
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('enforces project ownership for latest and history', async () => {
    prisma.project.findFirst.mockResolvedValue(null);
    await expect(service.latest('goal-1', 'other-user')).rejects.toMatchObject({ status: 404 });
    await expect(service.history('goal-1', 'other-user')).rejects.toMatchObject({ status: 404 });
    expect(prisma.smartServey.findFirst).not.toHaveBeenCalled();
    expect(prisma.smartServey.findMany).not.toHaveBeenCalled();
  });

  it('detects an out-of-date result by content version, independently of timestamps', async () => {
    prisma.smartServey.findFirst.mockResolvedValue({
      sourceVersion: 'older-version',
      createdAt: new Date(),
    });
    expect(await service.status('goal-1', 'user-1')).toMatchObject({
      state: 'pending',
      stale: true,
    });
  });

  it('persists a regeneration request and outbox entry atomically in queue mode', async () => {
    appConfig.rabbitmqUrl = 'amqp://example';
    await service.queue('goal-1');
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(prisma.smartOutbox.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ goalId: 'goal-1', attempt: 0, destination: 'work' }),
    });
    await vi.advanceTimersByTimeAsync(2000);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not expire a queued job just because it has waited longer than the AI timeout', async () => {
    appConfig.rabbitmqUrl = 'amqp://example';
    prisma.goal.findUnique.mockResolvedValue({ ...goal, smartStartedAt: new Date(Date.now() - 300_000) });
    prisma.smartOutbox.findFirst.mockResolvedValue({ id: 'outbox-1' });
    prisma.smartServey.findFirst.mockResolvedValue(null);
    expect(await service.status('goal-1', 'user-1')).toMatchObject({ state: 'pending' });
    expect(prisma.goal.updateMany).not.toHaveBeenCalled();
  });

  it('exposes an interrupted legacy job after switching to queue mode', async () => {
    appConfig.rabbitmqUrl = 'amqp://example';
    prisma.goal.findUnique.mockResolvedValue({ ...goal, smartStartedAt: new Date(Date.now() - 300_000) });
    prisma.smartOutbox.findFirst.mockResolvedValue(null);
    prisma.smartServey.findFirst.mockResolvedValue(null);
    expect(await service.status('goal-1', 'user-1')).toMatchObject({ state: 'failed' });
  });
});
