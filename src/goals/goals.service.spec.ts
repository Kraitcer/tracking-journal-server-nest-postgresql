import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GoalsService } from './goals.service.js';
import type { SmartServey } from './smart-servey.js';

describe('GoalsService SMART survey', () => {
  const SMART_SURVEY: SmartServey = {
    specific: {
      status: 'newGoal',
      definition: 'Client-provided specific definition',
      currentNameConclusion: null,
      proposedNames: null,
    },
    mesurable: {
      status: 'newGoal',
      definition: 'Client-provided measurable definition',
      currentGoalConclusion: null,
      proposedMeasures: null,
    },
    actionable: {
      status: 'newGoal',
      definition: 'Client-provided actionable definition',
      currentGoalConclusion: null,
      proposedActions: null,
    },
    resonable: {
      status: 'newGoal',
      definition: 'Client-provided reasonable definition',
      currentGoalConclusion: null,
      proposedReasons: null,
    },
    timeBound: {
      status: 'newGoal',
      definition: 'Client-provided time-bound definition',
      currentGoalConclusion: null,
      proposedTimeFrames: null,
    },
  };
  const prisma = {
    $queryRaw: vi.fn(),
    goal: {
      create: vi.fn(),
      updateMany: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    project: { findMany: vi.fn() },
    task: { groupBy: vi.fn() },
    subTask: { groupBy: vi.fn() },
  };
  const suggestions = { generate: vi.fn() };
  let service: GoalsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new GoalsService(prisma as never, suggestions as never);
    suggestions.generate.mockResolvedValue(null);
    prisma.goal.create.mockImplementation(async ({ data }) => data);
    prisma.goal.updateMany.mockResolvedValue({ count: 1 });
    prisma.task.groupBy.mockResolvedValue([]);
    prisma.subTask.groupBy.mockResolvedValue([]);
  });

  it('requires a SMART survey when creating a goal', async () => {
    await expect(
      service.create({ _id: 'goal-1', goalName: 'Read' }),
    ).rejects.toMatchObject({ status: 400 });
    expect(prisma.goal.create).not.toHaveBeenCalled();
  });

  it('persists a supplied survey on creation', async () => {
    const smart = structuredClone(SMART_SURVEY);
    smart.specific.status = 'corresponds';
    smart.specific.currentNameConclusion = 'A specific goal';
    smart.specific.proposedNames = ['Read ten books'];
    expect(await service.create({ smart })).toMatchObject({ smart });
  });

  it('saves generated fields while preserving the latest stored survey', async () => {
    const smart = structuredClone(SMART_SURVEY);
    smart.mesurable.proposedMeasures = ['Ten books'];
    smart.specific.currentNameConclusion = 'Keep this conclusion';
    const generated = {
      specific: { proposedNames: ['One', 'Two', 'Three'] },
      resonable: { status: 'corresponds', proposedReasons: ['A', 'B', 'C'] },
    };
    suggestions.generate.mockResolvedValue(generated);
    const storedSmart = structuredClone(smart);
    storedSmart.actionable.currentGoalConclusion = 'Updated after creation';
    const mergedSmart = {
      ...storedSmart,
      specific: { ...storedSmart.specific, ...generated.specific },
      resonable: { ...storedSmart.resonable, ...generated.resonable },
    };
    prisma.$queryRaw.mockResolvedValue([{
      id: 'goal-1',
      smart: mergedSmart,
    }]);
    const result = await service.create({
      _id: 'goal-1',
      currentProjectID: 'project-1',
      goalName: 'Read',
      smart,
    });
    expect(suggestions.generate).toHaveBeenCalledWith(
      'project-1',
      'goal-1',
      'Read',
    );
    expect(prisma.$queryRaw).toHaveBeenCalledOnce();
    expect(prisma.$queryRaw.mock.calls[0].slice(1)).toEqual([
      JSON.stringify(generated.specific),
      JSON.stringify(generated.resonable),
      'goal-1',
    ]);
    expect(result).toMatchObject({
      smart: mergedSmart,
      creationStatus: { server: 'success', ai: 'success' },
    });
  });

  it('reports AI failure without changing the saved SMART survey', async () => {
    const smart = structuredClone(SMART_SURVEY);
    const result = await service.create({
      _id: 'goal-1',
      goalName: 'Read',
      smart,
    });
    expect(result).toMatchObject({
      smart,
      creationStatus: { server: 'success', ai: 'failed' },
    });
    expect(result.smart).toEqual(smart);
    expect(prisma.$queryRaw).not.toHaveBeenCalled();
  });

  it('does not report success if saving generated SMART fails', async () => {
    suggestions.generate.mockResolvedValue({
      specific: { proposedNames: ['One', 'Two', 'Three'] },
      resonable: { status: 'newGoal', proposedReasons: ['A', 'B', 'C'] },
    });
    prisma.$queryRaw.mockRejectedValue(new Error('Database unavailable'));
    await expect(
      service.create({ goalName: 'Read', smart: SMART_SURVEY }),
    ).rejects.toThrow('Database unavailable');
  });

  it('reports a missing goal if it is deleted before saving AI suggestions', async () => {
    suggestions.generate.mockResolvedValue({
      specific: { proposedNames: ['One', 'Two', 'Three'] },
      resonable: { status: 'newGoal', proposedReasons: ['A', 'B', 'C'] },
    });
    prisma.$queryRaw.mockResolvedValue([]);
    await expect(
      service.create({ goalName: 'Read', smart: SMART_SURVEY }),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('updates and returns the complete survey including nulls and suggestions', async () => {
    const smart = structuredClone(SMART_SURVEY);
    smart.timeBound.status = 'corresponds';
    smart.timeBound.currentGoalConclusion = 'By December';
    smart.timeBound.proposedTimeFrames = ['2026-12-01'];
    smart.actionable.proposedActions = [];
    prisma.goal.findUnique.mockResolvedValue({ id: 'goal-1', smart });

    expect(await service.update('goal-1', { smart })).toEqual({
      id: 'goal-1',
      smart,
    });
    expect(prisma.goal.updateMany).toHaveBeenCalledWith({
      where: { id: 'goal-1' },
      data: { smart },
    });
  });

  it('does not overwrite smart when updating another field', async () => {
    await service.update('goal-1', { goalName: 'Updated' });
    expect(prisma.goal.updateMany).toHaveBeenCalledWith({
      where: { id: 'goal-1' },
      data: { goalName: 'Updated' },
    });
  });

  it.each([true, false, null, {}, { specific: { status: 'newGoal' } }])(
    'rejects invalid smart payload %j before writing',
    async (smart) => {
      await expect(service.create({ smart })).rejects.toMatchObject({
        status: 400,
      });
      await expect(service.update('goal-1', { smart })).rejects.toMatchObject({
        status: 400,
      });
      expect(prisma.goal.create).not.toHaveBeenCalled();
      expect(prisma.goal.updateMany).not.toHaveBeenCalled();
    },
  );

  it.each([
    { status: 'invalid' },
    { currentNameConclusion: 123 },
    { proposedNames: [123] },
    { extra: 'unexpected' },
  ])('rejects invalid criterion fields %j', async (changes) => {
    const smart = structuredClone(SMART_SURVEY);
    Object.assign(smart.specific, changes);
    await expect(service.update('goal-1', { smart })).rejects.toMatchObject({
      status: 400,
    });
    expect(prisma.goal.updateMany).not.toHaveBeenCalled();
  });

  it('preserves SMART data in project and user goal responses', async () => {
    const goals = [{ id: 'goal-1', smart: SMART_SURVEY }];
    prisma.goal.findMany.mockResolvedValue(goals);
    prisma.project.findMany.mockResolvedValue([{ id: 'project-1' }]);
    expect(await service.findByProject('project-1')).toMatchObject(goals);
    expect(await service.findByUser('user-1')).toMatchObject(goals);
  });

  it('retains the not-found response for SMART updates', async () => {
    prisma.goal.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.update('missing', { smart: SMART_SURVEY }),
    ).rejects.toMatchObject({ status: 404 });
  });
});
