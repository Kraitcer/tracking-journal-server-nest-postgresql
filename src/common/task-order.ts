import type { Prisma } from '../generated/prisma/client.js';

export async function lockTaskOrder(
  tx: Prisma.TransactionClient,
  kind: 'task' | 'subTask',
  parentId: string | null,
) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${kind}), hashtext(${JSON.stringify(parentId)}))::text`;
}
