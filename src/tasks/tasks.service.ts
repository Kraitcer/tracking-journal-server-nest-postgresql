import { HttpStatus, Injectable } from '@nestjs/common';
import { type Body, httpError, joiValidate } from '../common/http.js';
import { PrismaService } from '../database/prisma.service.js';
import { taskJoiSchema } from './task.schema.js';
import { lockTaskOrder } from '../common/task-order.js';

const EDITABLE_FIELDS = [
  'taskName',
  'goal_id',
  'project_id',
  'description',
  'isEditing',
  'status',
];

function toResponse(doc: Body) {
  return {
    id: doc.id,
    taskName: doc.taskName,
    goal_id: doc.goal_id,
    project_id: doc.project_id,
    description: doc.description || '',
    isEditing: Boolean(doc.isEditing),
    status: doc.status,
    priority: doc.priority,
  };
}

@Injectable()
export class TasksService {
  constructor(private readonly prisma: PrismaService) {}

  async findByGoal(goalId: string) {
    const tasks = await this.prisma.task.findMany({
      where: { goal_id: goalId },
      orderBy: [{ priority: 'asc' }, { id: 'asc' }],
    });
    return tasks.map(toResponse);
  }

  async create(body: Body) {
    const payload = {
      id: body._id || body.id,
      taskName: body.taskName,
      goal_id: body.goal_id,
      project_id: body.project_id,
      description: body.description,
      isEditing: body.isEditing,
      status: body.status,
    };
    joiValidate(taskJoiSchema, payload);

    const task = await this.prisma.$transaction(async (tx) => {
      const goalId = payload.goal_id ?? null;
      await lockTaskOrder(tx, 'task', goalId);
      const { _min } = await tx.task.aggregate({
        where: { goal_id: goalId },
        _min: { priority: true },
      });
      return tx.task.create({
        data: {
          ...payload,
          isEditing: Boolean(payload.isEditing),
          priority: (_min.priority ?? 0) - 1,
        },
      });
    });
    return toResponse(task);
  }

  async reorder(body: Body) {
    const { goal_id: goalId, taskOrder } = body;
    if (typeof goalId !== 'string' || !goalId || !Array.isArray(taskOrder) ||
        taskOrder.some((item) => !item || typeof item._id !== 'string' || !item._id)) {
      throw httpError(HttpStatus.BAD_REQUEST, 'Invalid task order');
    }
    const ids: string[] = taskOrder.map((item: Body) => item._id);
    if (new Set(ids).size !== ids.length) {
      throw httpError(HttpStatus.BAD_REQUEST, 'Duplicate task IDs');
    }

    await this.prisma.$transaction(async (tx) => {
      await lockTaskOrder(tx, 'task', goalId);
      const tasks = await tx.task.findMany({
        where: { goal_id: goalId },
        select: { id: true },
      });
      const existing = new Set(tasks.map((task) => task.id));
      if (tasks.length !== ids.length || ids.some((id) => !existing.has(id))) {
        throw httpError(HttpStatus.CONFLICT, 'Task list changed; reload and retry');
      }
      for (const [priority, id] of ids.entries()) {
        const result = await tx.task.updateMany({
          where: { id, goal_id: goalId },
          data: { priority },
        });
        if (result.count !== 1) {
          throw httpError(HttpStatus.CONFLICT, 'Task list changed; reload and retry');
        }
      }
    });
    return { message: 'Task order updated successfully' };
  }

  async removeByGoal(goalId: string) {
    const result = await this.prisma.task.deleteMany({
      where: { goal_id: goalId },
    });
    return { deleted: result.count };
  }

  async removeByProject(projectId: string) {
    const result = await this.prisma.task.deleteMany({
      where: { project_id: projectId },
    });
    return { deleted: result.count };
  }

  async update(id: string, body: Body) {
    const changes = Object.fromEntries(
      EDITABLE_FIELDS.filter((key) => body[key] !== undefined).map((key) => [
        key,
        body[key],
      ]),
    );
    joiValidate(taskJoiSchema, { id, ...changes });

    const result = await this.prisma.task.updateMany({
      where: { id },
      data: changes,
    });
    if (!result.count) throw httpError(HttpStatus.NOT_FOUND, 'Task not found');
    const task = await this.prisma.task.findUnique({ where: { id } });
    if (!task) throw httpError(HttpStatus.NOT_FOUND, 'Task not found');
    return toResponse(task);
  }

  async remove(id: string) {
    const task = await this.prisma.task.findUnique({ where: { id } });
    if (!task) throw httpError(HttpStatus.NOT_FOUND, 'Task not found');
    await this.prisma.task.delete({ where: { id } });
    return toResponse(task);
  }
}
