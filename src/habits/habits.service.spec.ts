import { describe, expect, it, vi } from 'vitest';
import { HabitsService } from './habits.service.js';

describe('HabitsService', () => {
  it('returns saved habit types when loading habits for a user', async () => {
    const prisma = {
      habit: {
        findMany: vi.fn().mockResolvedValue([
          {
            id: 'habit-1',
            user_id: 'user-1',
            name: 'Exercise',
            direction: 'good',
            status: 'building',
            type: 'health',
            createdAt: new Date(),
            updatedAt: new Date(),
          },
          {
            id: 'habit-2',
            user_id: 'user-1',
            name: 'New habit',
            direction: 'good',
            status: 'desired',
            type: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        ]),
      },
    };
    const service = new HabitsService(prisma as never);

    expect(await service.findByUser('user-1')).toEqual([
      {
        id: 'habit-1',
        user_id: 'user-1',
        name: 'Exercise',
        direction: 'good',
        status: 'building',
        type: 'health',
      },
      {
        id: 'habit-2',
        user_id: 'user-1',
        name: 'New habit',
        direction: 'good',
        status: 'desired',
        type: null,
      },
    ]);
    expect(prisma.habit.findMany).toHaveBeenCalledWith({
      where: { user_id: 'user-1' },
      orderBy: { name: 'asc' },
    });
  });
});
