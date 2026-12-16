import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GoalsService } from './goals.service.js';
import { initialCriteria } from '../smart-servey/smart-servey.js';

describe('GoalsService SMART integration', () => {
  const job = {
    smartJobId: 'job-1',
    smartStatus: 'pending',
    smartStartedAt: new Date('2026-01-01'),
    smartError: null,
  };
  const goal = {
    id: 'goal-1',
    goalName: 'Read',
    description: '',
    dueDate: '',
  };
  const prisma = {
    goal: {
      create: vi.fn(),
      updateMany: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    project: { findMany: vi.fn() },
    task: { groupBy: vi.fn() },
    subTask: { groupBy: vi.fn() },
    $transaction: vi.fn(),
  };
  const smart = {
    newJob: vi.fn(() => job),
    generateForNewGoal: vi.fn(),
    runInBackground: vi.fn(),
    enqueue: vi.fn(),
    usesQueue: false,
  };
  const service = new GoalsService(prisma as never, smart as never);

  beforeEach(() => {
    vi.clearAllMocks();
    smart.usesQueue = false;
    prisma.$transaction.mockImplementation(async (callback) => callback(prisma));
    prisma.goal.create.mockResolvedValue(goal);
    prisma.goal.findUnique.mockResolvedValue(goal);
    prisma.goal.updateMany.mockResolvedValue({ count: 1 });
    prisma.task.groupBy.mockResolvedValue([]);
    prisma.subTask.groupBy.mockResolvedValue([]);
  });

  it('creates the initial survey atomically with the goal and starts analysis', async () => {
    expect(await service.create({ _id: 'goal-1', goalName: 'Read' })).toEqual(goal);
    expect(prisma.goal.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        id: 'goal-1',
        ...job,
        smartSurveys: { create: initialCriteria() },
      }),
    });
    expect(smart.generateForNewGoal).toHaveBeenCalledWith('goal-1', 'job-1');
    expect(Object.values(initialCriteria()).every((criterion) =>
      criterion.status === 'not_enough_data' &&
      criterion.score === 0 && criterion.confidence === 0,
    )).toBe(true);
  });

  it('does not start analysis if creating the goal fails', async () => {
    prisma.goal.create.mockRejectedValue(new Error('database unavailable'));
    await expect(service.create({ goalName: 'Read' })).rejects.toThrow('database unavailable');
    expect(smart.generateForNewGoal).not.toHaveBeenCalled();
  });

  it('creates the goal and its outbox entry in the same transaction when queueing is enabled', async () => {
    smart.usesQueue = true;
    await service.create({ _id: 'goal-1', goalName: 'Read' });
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(smart.enqueue).toHaveBeenCalledWith(prisma, 'goal-1', 'job-1');
  });

  it('records a changed goal and its outbox entry in the same transaction', async () => {
    smart.usesQueue = true;
    await service.update('goal-1', { goalName: 'Write' });
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(smart.enqueue).toHaveBeenCalledWith(prisma, 'goal-1', 'job-1');
  });

  it.each([
    { goalName: 'Write' },
    { description: 'description-1' },
    { dueDate: '2026-12-01' },
  ])('queues analysis for a content change %j', async (changes) => {
    await service.update('goal-1', changes);
    expect(prisma.goal.updateMany).toHaveBeenCalledWith({
      where: { id: 'goal-1' },
      data: expect.objectContaining({ ...changes, ...job, updatedAt: expect.any(Date), smartContentVersion: job.smartJobId }),
    });
    expect(smart.runInBackground).toHaveBeenCalledWith('goal-1', 'job-1');
  });

  it.each([{ padMode: 'smart' }, { status: 'done' }, { goalName: 'Read' }])(
    'does not generate for non-content or unchanged updates %j',
    async (changes) => {
      await service.update('goal-1', changes);
      expect(smart.runInBackground).not.toHaveBeenCalled();
      expect(prisma.goal.updateMany.mock.calls[0][0].data).not.toHaveProperty('smartJobId');
    },
  );

  it('rejects the obsolete smart goal field', async () => {
    await expect(service.update('goal-1', { smart: {} })).rejects.toMatchObject({ status: 400 });
    expect(prisma.goal.updateMany).not.toHaveBeenCalled();
  });

  it('returns not found without queuing an analysis', async () => {
    prisma.goal.findUnique.mockResolvedValue(null);
    await expect(service.update('missing', { goalName: 'New' })).rejects.toMatchObject({ status: 404 });
    expect(smart.runInBackground).not.toHaveBeenCalled();
  });

  it('still returns goals with task counters', async () => {
    prisma.goal.findMany.mockResolvedValue([goal]);
    prisma.project.findMany.mockResolvedValue([{ id: 'project-1' }]);
    expect(await service.findByProject('project-1')).toMatchObject([{ id: 'goal-1', tasks: 0 }]);
    expect(await service.findByUser('user-1')).toMatchObject([{ id: 'goal-1', tasks: 0 }]);
    expect(prisma.task.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: { goal_id: { in: ['goal-1'] }, status: { not: 'competed' } },
    }));
    expect(prisma.subTask.groupBy).toHaveBeenCalledWith(expect.objectContaining({
      where: { goal_id: { in: ['goal-1'] }, status: { not: 'competed' } },
    }));
  });
});
