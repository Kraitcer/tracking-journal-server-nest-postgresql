import { describe, expect, it, vi } from 'vitest';
import { TasksService } from './tasks.service.js';
import { SubTasksService } from '../sub-tasks/sub-tasks.service.js';

function setup() {
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    $transaction: vi.fn(),
    task: {
      aggregate: vi.fn().mockResolvedValue({ _min: { priority: -3 } }),
      create: vi.fn().mockImplementation(({ data }) => Promise.resolve(data)),
      findMany: vi.fn().mockResolvedValue([{ id: 'a' }, { id: 'hidden' }, { id: 'b' }]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    subTask: {
      aggregate: vi.fn().mockResolvedValue({ _min: { priority: 2 } }),
      create: vi.fn().mockImplementation(({ data }) => Promise.resolve(data)),
      findMany: vi.fn().mockResolvedValue([]),
    },
  };
  prisma.$transaction.mockImplementation(async (callback) => callback(prisma));
  return {
    prisma,
    tasks: new TasksService(prisma as never),
    subTasks: new SubTasksService(prisma as never),
  };
}

describe('task ordering', () => {
  it('creates tasks and subtasks ahead of their siblings', async () => {
    const { prisma, tasks, subTasks } = setup();
    expect(await tasks.create({ _id: 'new', goal_id: 'g' })).toMatchObject({ priority: -4 });
    expect(prisma.task.aggregate).toHaveBeenCalledWith({
      where: { goal_id: 'g' }, _min: { priority: true },
    });
    expect(await subTasks.create({ _id: 'new-sub', task_id: 'a' })).toMatchObject({ priority: 1 });
    expect(prisma.subTask.aggregate).toHaveBeenCalledWith({
      where: { task_id: 'a' }, _min: { priority: true },
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('loads records with stable priority ordering', async () => {
    const { prisma, tasks, subTasks } = setup();
    await tasks.findByGoal('g');
    expect(prisma.task.findMany).toHaveBeenCalledWith({
      where: { goal_id: 'g' }, orderBy: [{ priority: 'asc' }, { id: 'asc' }],
    });
    await subTasks.findByGoal('g');
    expect(prisma.subTask.findMany).toHaveBeenCalledWith(expect.objectContaining({
      orderBy: [{ priority: 'asc' }, { id: 'asc' }],
    }));
  });

  it('saves the full order, including hidden tasks', async () => {
    const { prisma, tasks } = setup();
    await tasks.reorder({
      goal_id: 'g', taskOrder: [{ _id: 'b' }, { _id: 'hidden' }, { _id: 'a' }],
    });
    expect(prisma.task.updateMany.mock.calls.map(([arg]) => arg)).toEqual([
      { where: { id: 'b', goal_id: 'g' }, data: { priority: 0 } },
      { where: { id: 'hidden', goal_id: 'g' }, data: { priority: 1 } },
      { where: { id: 'a', goal_id: 'g' }, data: { priority: 2 } },
    ]);
  });

  it('rejects duplicate, stale and foreign task IDs without changing priorities', async () => {
    const { prisma, tasks } = setup();
    await expect(tasks.reorder({
      goal_id: 'g', taskOrder: [{ _id: 'a' }, { _id: 'a' }],
    })).rejects.toMatchObject({ status: 400 });
    await expect(tasks.reorder({
      goal_id: 'g', taskOrder: [{ _id: 'a' }, { _id: 'b' }],
    })).rejects.toMatchObject({ status: 409 });
    await expect(tasks.reorder({
      goal_id: 'g', taskOrder: [{ _id: 'a' }, { _id: 'b' }, { _id: 'other' }],
    })).rejects.toMatchObject({ status: 409 });
    expect(prisma.task.updateMany).not.toHaveBeenCalled();
  });
});
