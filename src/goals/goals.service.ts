import { HttpStatus, Injectable } from '@nestjs/common';
import { type Body, httpError, joiValidate } from '../common/http.js';
import { PrismaService } from '../database/prisma.service.js';
import type { Goal } from '../generated/prisma/client.js';
import { goalCreateJoiSchema, goalJoiSchema } from './goal.schema.js';
import { SmartServeyService } from '../smart-servey/smart-servey.service.js';
import { initialCriteria } from '../smart-servey/smart-servey.js';

const NOT_FOUND = 'Fucking fuck...';

function publicGoal(goal: Goal) {
  const { smartStatus, smartJobId, smartStartedAt, smartError, smartContentVersion, ...fields } = goal;
  return fields;
}

function mapGoalFields(body: Body): Body {
  const {
    id,
    _id,
    goalName,
    currentProjectID,
    description,
    status,
    padMode,
    creationDate,
    timeSpent,
    dueDate,
  } = body;
  return {
    id: id ?? _id,
    goalName,
    currentProjectID,
    description,
    status,
    padMode,
    creationDate,
    timeSpent,
    dueDate,
  };
}

@Injectable()
export class GoalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly smartServey: SmartServeyService,
  ) {}

  async allGoalsInfo(userId: string) {
    const projects = await this.prisma.project.findMany({
      where: { user_id: userId },
      select: { id: true },
    });
    const projectIds = projects.map((project) => project.id);
    const goals = await this.prisma.goal.findMany({
      where: { currentProjectID: { in: projectIds } },
      select: { currentProjectID: true, status: true },
    });
    const grouped = new Map<
      string | null,
      { queueTasks: number; developmentTasks: number; doneTasks: number }
    >();
    for (const goal of goals) {
      const counts = grouped.get(goal.currentProjectID) ?? {
        queueTasks: 0,
        developmentTasks: 0,
        doneTasks: 0,
      };
      if (goal.status === 'queue') counts.queueTasks += 1;
      if (goal.status === 'development') counts.developmentTasks += 1;
      if (goal.status === 'done') counts.doneTasks += 1;
      grouped.set(goal.currentProjectID, counts);
    }
    return [...grouped].map(([currentProjectID, counts]) => ({
      currentProjectID,
      ...counts,
    }));
  }

  async findByProject(projectID: string) {
    const goals = await this.prisma.goal.findMany({
      where: { currentProjectID: projectID },
      orderBy: { priority: 'asc' },
    });
    return this.withCounters(goals);
  }

  async findByUser(userId: string) {
    const projects = await this.prisma.project.findMany({
      where: { user_id: userId },
      select: { id: true },
    });
    const projectIDs = projects.map((project) => project.id);
    if (projectIDs.length === 0) return [];

    const goals = await this.prisma.goal.findMany({
      where: { currentProjectID: { in: projectIDs } },
      orderBy: { priority: 'asc' },
    });
    return this.withCounters(goals);
  }

  private async withCounters(goals: Goal[]) {
    if (goals.length === 0) return [];
    const goalIds = goals.map((goal) => goal.id);
    const [subTaskCounts, taskCounts] = await Promise.all([
      this.prisma.subTask.groupBy({
        by: ['goal_id'],
        where: { goal_id: { in: goalIds }, status: { not: 'competed' } },
        _count: { _all: true },
      }),
      this.prisma.task.groupBy({
        by: ['goal_id'],
        where: { goal_id: { in: goalIds }, status: { not: 'competed' } },
        _count: { _all: true },
      }),
    ]);
    const subTasksByGoal = new Map(
      subTaskCounts.map((entry) => [entry.goal_id, entry._count._all]),
    );
    const tasksByGoal = new Map(
      taskCounts.map((entry) => [entry.goal_id, entry._count._all]),
    );

    return goals.map((goal) => Object.assign({
      id: goal.id,
      padMode: goal.padMode || 'goalsPageMain',
      subTasks: subTasksByGoal.get(goal.id) ?? 0,
      tasks: tasksByGoal.get(goal.id) ?? 0,
    }, publicGoal(goal)));
  }

  async create(body: Body) {
    joiValidate(goalCreateJoiSchema, body);
    const job = this.smartServey.newJob();
    const data = {
      ...mapGoalFields(body),
      ...job,
      smartSurveys: { create: initialCriteria() },
    };
    const goal = this.smartServey.usesQueue
      ? await this.prisma.$transaction(async (tx) => {
        const created = await tx.goal.create({ data });
        await this.smartServey.enqueue(tx, created.id, job.smartJobId);
        return created;
      })
      : await this.prisma.goal.create({ data });
    this.smartServey.generateForNewGoal(goal.id, job.smartJobId);
    return publicGoal(goal);
  }

  async reorder(body: Body) {
    const { currentProjectID, goalsOrder } = body;
    try {
      const goals = await this.prisma.goal.findMany({
        where: { currentProjectID },
      });
      const order = goalsOrder as Body[];
      const orderMap = new Map<string, number>(
        order.map((goal, index) => [goal._id, index]),
      );

      await Promise.all(
        goals.map(async (goal) => {
          const goalId = goal.id;
          const fromClient = order.find((el) => el._id === goalId);
          if (!fromClient) return;

          goal.status = fromClient.status;
          const priority = orderMap.get(goalId);
          if (priority !== undefined) goal.priority = priority;

          await this.prisma.goal.update({
            where: { id: goalId },
            data: { status: fromClient.status, priority },
          });
        }),
      );

      return { message: 'Project order updated successfully' };
    } catch (error) {
      console.error('Error updating project order:', error);
      throw httpError(HttpStatus.INTERNAL_SERVER_ERROR, {
        error: 'Internal Server Error',
      });
    }
  }

  async update(id: string, body: Body) {
    const changes = Object.fromEntries(
      Object.entries(body ?? {}).filter(([, value]) => value !== ''),
    );
    joiValidate(goalJoiSchema, changes);
    const previous = await this.prisma.goal.findUnique({ where: { id } });
    if (!previous) throw httpError(HttpStatus.NOT_FOUND, NOT_FOUND);
    const contentChanged = (['goalName', 'description', 'dueDate'] as const).some(
      (field) => changes[field] !== undefined && changes[field] !== previous[field],
    );
    const job = contentChanged ? this.smartServey.newJob() : undefined;
    const data = {
      ...changes,
      updatedAt: new Date(),
      ...(job ? { ...job, smartContentVersion: job.smartJobId } : {}),
    };
    const result = job && this.smartServey.usesQueue
      ? await this.prisma.$transaction(async (tx) => {
        const updated = await tx.goal.updateMany({ where: { id }, data });
        if (updated.count) await this.smartServey.enqueue(tx, id, job.smartJobId);
        return updated;
      })
      : await this.prisma.goal.updateMany({ where: { id }, data });
    if (!result.count) throw httpError(HttpStatus.NOT_FOUND, NOT_FOUND);
    const goal = await this.prisma.goal.findUnique({ where: { id } });
    if (!goal) throw httpError(HttpStatus.NOT_FOUND, NOT_FOUND);
    if (job) this.smartServey.runInBackground(id, job.smartJobId);
    return publicGoal(goal);
  }

  async removeByProject(projectID: string) {
    try {
      const result = await this.prisma.goal.deleteMany({
        where: { currentProjectID: projectID },
      });
      return { deletedCount: result.count };
    } catch (err) {
      console.error('Error deleting goals by project:', err);
      throw httpError(HttpStatus.INTERNAL_SERVER_ERROR, {
        message: 'Internal Server Error',
      });
    }
  }

  async remove(id: string) {
    const goal = await this.prisma.goal.findUnique({ where: { id } });
    if (!goal) throw httpError(HttpStatus.NOT_FOUND, NOT_FOUND);
    await this.prisma.goal.delete({ where: { id } });
    return publicGoal(goal);
  }
}
