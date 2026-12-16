import { describe, expect, it, vi } from 'vitest';
import { TasksService } from './tasks.service.js';
import { SubTasksService } from '../sub-tasks/sub-tasks.service.js';

describe('task and subtask status', () => {
  it('creates tasks with the database default and saves status updates', async () => {
    const task = { id: 't1', taskName: 'Task', status: 'inProgress' };
    const prisma = {
      task: {
        aggregate: vi.fn().mockResolvedValue({ _min: { priority: null } }),
        create: vi.fn().mockResolvedValue(task),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue({ ...task, status: 'onHold' }),
      },
      $queryRaw: vi.fn(),
      $transaction: vi.fn(),
    };
    prisma.$transaction.mockImplementation(async (callback) => callback(prisma));
    const service = new TasksService(prisma as never);
    expect(await service.create({ _id: 't1', taskName: 'Task' })).toMatchObject({ status: 'inProgress' });
    expect(await service.update('t1', { status: 'onHold' })).toMatchObject({ status: 'onHold' });
    expect(prisma.task.updateMany).toHaveBeenCalledWith({
      where: { id: 't1' }, data: { status: 'onHold' },
    });
    await expect(service.update('t1', { status: 'invalid' })).rejects.toMatchObject({ status: 400 });
  });

  it('creates, updates and returns subtask status', async () => {
    const subTask = { id: 's1', task_id: 't1', status: 'competed' };
    const prisma = {
      task: { findMany: vi.fn().mockResolvedValue([{ id: 't1' }]) },
      subTask: {
        aggregate: vi.fn().mockResolvedValue({ _min: { priority: null } }),
        create: vi.fn().mockResolvedValue({ ...subTask, status: 'inProgress' }),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUnique: vi.fn().mockResolvedValue(subTask),
        findMany: vi.fn().mockResolvedValue([subTask]),
      },
      $queryRaw: vi.fn(),
      $transaction: vi.fn(),
    };
    prisma.$transaction.mockImplementation(async (callback) => callback(prisma));
    const service = new SubTasksService(prisma as never);
    expect(await service.create({ _id: 's1', task_id: 't1' })).toMatchObject({ status: 'inProgress' });
    expect(await service.update('s1', { status: 'competed' })).toMatchObject({ status: 'competed' });
    expect(prisma.subTask.updateMany).toHaveBeenCalledWith({
      where: { id: 's1' }, data: expect.objectContaining({ status: 'competed' }),
    });
    expect(await service.findByGoal('g1')).toMatchObject([{ status: 'competed' }]);
    prisma.subTask.findMany.mockResolvedValueOnce([]);
    expect(await service.findByGoal('g1')).toEqual([]);
    await expect(service.update('s1', { status: 'invalid' })).rejects.toMatchObject({ status: 400 });
  });
});
