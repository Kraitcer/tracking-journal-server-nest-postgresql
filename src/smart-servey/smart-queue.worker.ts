import { randomUUID } from 'node:crypto';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import * as amqp from 'amqplib';
import type { Channel, ChannelModel, ConfirmChannel, ConsumeMessage } from 'amqplib';
import { appConfig } from '../config.js';
import { PrismaService } from '../database/prisma.service.js';
import { SmartServeyService } from './smart-servey.service.js';

const WORK_QUEUE = 'smart.analysis';
const DEAD_QUEUE = 'smart.analysis.dead';
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 10_000;

interface Job {
  goalId: string;
  jobId: string;
  attempt: number;
}

function parseJob(content: Buffer): Job {
  const value: unknown = JSON.parse(content.toString('utf8'));
  if (
    typeof value !== 'object' || value === null ||
    !('goalId' in value) || typeof value.goalId !== 'string' || !value.goalId ||
    !('jobId' in value) || typeof value.jobId !== 'string' || !value.jobId ||
    !('attempt' in value) || typeof value.attempt !== 'number' ||
    !Number.isInteger(value.attempt) || value.attempt < 0 || value.attempt >= MAX_ATTEMPTS
  ) throw new Error('Invalid SMART queue message');
  return { goalId: value.goalId, jobId: value.jobId, attempt: value.attempt };
}

@Injectable()
export class SmartQueueWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SmartQueueWorker.name);
  private stopping = false;
  private connection?: ChannelModel;
  private loop?: Promise<void>;
  private wake?: () => void;

  constructor(
    private readonly prisma: PrismaService,
    private readonly smart: SmartServeyService,
  ) {}

  onModuleInit() {
    if (!appConfig.rabbitmqUrl) throw new Error('RABBITMQ_URL must be configured for the SMART worker');
    this.loop = this.connectLoop();
  }

  async onModuleDestroy() {
    this.stopping = true;
    this.wake?.();
    if (this.connection) await this.connection.close();
    await this.loop;
  }

  private async connectLoop() {
    while (!this.stopping) {
      try {
        await this.runSession();
      } catch (error) {
        this.logger.error(`SMART queue connection failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (!this.stopping) await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 5000);
        this.wake = () => { clearTimeout(timer); resolve(); };
      });
      this.wake = undefined;
    }
  }

  private async runSession() {
    const connection = await amqp.connect(appConfig.rabbitmqUrl);
    this.connection = connection;
    connection.on('error', (error: Error) => this.logger.error(`RabbitMQ connection error: ${error.message}`));
    const closed = new Promise<void>((resolve) => connection.once('close', resolve));
    let timer: ReturnType<typeof setInterval> | undefined;
    try {
      const channel = await connection.createChannel();
      const publisher = await connection.createConfirmChannel();
      for (const current of [channel, publisher]) {
        current.on('error', (error: Error) => this.logger.error(`RabbitMQ channel error: ${error.message}`));
        current.once('close', () => { if (!this.stopping) this.closeConnection(connection); });
      }
      await channel.assertQueue(DEAD_QUEUE, { durable: true });
      await channel.assertQueue(WORK_QUEUE, {
        durable: true,
        deadLetterExchange: '',
        deadLetterRoutingKey: DEAD_QUEUE,
      });
      await channel.prefetch(1);
      await channel.consume(WORK_QUEUE, (message) => {
        if (!message) {
          this.logger.error('SMART consumer was cancelled by RabbitMQ');
          this.closeConnection(connection);
          return;
        }
        void this.consume(channel, message).catch((error: unknown) => {
          this.logger.error(`SMART message processing failed: ${error instanceof Error ? error.message : String(error)}`);
          this.closeConnection(connection);
        });
      }, { noAck: false });

      let publishing = false;
      const flush = async () => {
        if (publishing) return;
        publishing = true;
        try {
          await this.publishPending(publisher);
        } finally {
          publishing = false;
        }
      };
      const dispatch = () => {
        void flush().catch((error: unknown) => {
          this.logger.error(`SMART outbox dispatch failed: ${error instanceof Error ? error.message : String(error)}`);
          this.closeConnection(connection);
        });
      };
      dispatch();
      timer = setInterval(dispatch, 1000);
      this.logger.log('SMART worker connected');
      await closed;
    } finally {
      if (timer) clearInterval(timer);
      this.connection = undefined;
      try {
        await connection.close();
      } catch (error) {
        this.logger.debug(`RabbitMQ connection already closed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  private closeConnection(connection: ChannelModel) {
    void connection.close().catch((error: unknown) => {
      this.logger.debug(`RabbitMQ connection close: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  private async publishPending(channel: ConfirmChannel) {
    const now = new Date();
    const entries = await this.prisma.smartOutbox.findMany({
      where: { sentAt: null, availableAt: { lte: now }, OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }] },
      orderBy: { availableAt: 'asc' },
      take: 50,
    });
    for (const entry of entries) {
      const leaseId = randomUUID();
      const claimed = await this.prisma.smartOutbox.updateMany({
        where: { id: entry.id, sentAt: null, OR: [{ leaseUntil: null }, { leaseUntil: { lt: new Date() } }] },
        data: { leaseId, leaseUntil: new Date(Date.now() + 60_000) },
      });
      if (!claimed.count) continue;
      const content = Buffer.from(JSON.stringify({ goalId: entry.goalId, jobId: entry.jobId, attempt: entry.attempt }));
      if (entry.destination !== 'work' && entry.destination !== 'dead') {
        throw new Error(`Unknown SMART outbox destination: ${entry.destination}`);
      }
      const queue = entry.destination === 'work' ? WORK_QUEUE : DEAD_QUEUE;
      await this.publish(channel, queue, content, entry.id);
      await this.prisma.smartOutbox.updateMany({
        where: { id: entry.id, leaseId, sentAt: null },
        data: { sentAt: new Date(), leaseId: null, leaseUntil: null },
      });
    }
  }

  private async publish(channel: ConfirmChannel, queue: string, content: Buffer, messageId: string) {
    await new Promise<void>((resolve, reject) => {
      let returned = false;
      const onReturn = (message: ConsumeMessage) => {
        if (message.properties.messageId === messageId) returned = true;
      };
      channel.on('return', onReturn);
      channel.sendToQueue(queue, content, { persistent: true, mandatory: true, messageId }, (error) => {
        channel.removeListener('return', onReturn);
        if (error) reject(error);
        else if (returned) reject(new Error(`SMART message was not routed to ${queue}`));
        else resolve();
      });
    });
  }

  private async consume(channel: Channel, message: ConsumeMessage) {
    let job: Job;
    try {
      job = parseJob(message.content);
    } catch (error) {
      this.logger.error(`Rejecting invalid SMART message: ${error instanceof Error ? error.message : String(error)}`);
      channel.nack(message, false, false);
      return;
    }
    try {
      await this.smart.run(job.goalId, job.jobId);
    } catch (error) {
      this.logger.warn(`SMART attempt ${job.attempt + 1} failed for goal ${job.goalId}: ${error instanceof Error ? error.message : String(error)}`);
      await this.scheduleFailure(job);
    }
    channel.ack(message);
  }

  private async scheduleFailure(job: Job) {
    const final = job.attempt + 1 >= MAX_ATTEMPTS;
    const destination = final ? 'dead' : 'work';
    const attempt = final ? job.attempt : job.attempt + 1;
    await this.prisma.$transaction(async (tx) => {
      const current = await tx.goal.updateMany({
        where: { id: job.goalId, smartJobId: job.jobId, smartStatus: 'pending' },
        data: final
          ? { smartStatus: 'failed', smartJobId: null, smartError: 'Не удалось получить SMART-анализ. Попробуйте ещё раз.' }
          : { smartStatus: 'pending' },
      });
      if (!current.count) return;
      await tx.smartOutbox.upsert({
        where: { jobId_attempt_destination: { jobId: job.jobId, attempt, destination } },
        create: {
          goalId: job.goalId, jobId: job.jobId, attempt, destination,
          availableAt: new Date(Date.now() + (final ? 0 : RETRY_DELAY_MS)),
        },
        update: {},
      });
    });
  }
}
