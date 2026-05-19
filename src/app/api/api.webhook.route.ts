/**
 * Webhook endpoint — simulates a payment gateway confirming a subscription.
 *
 * Idempotency guarantee:
 *   - Caller supplies an `idempotencyKey` (UUID or any unique string).
 *   - On first call: process action, store key in webhook_events table.
 *   - On subsequent calls with same key: detect duplicate via unique constraint,
 *     return 200 with idempotent=true, perform NO side effects.
 *
 * This means the webhook can be retried unlimited times safely — the quota will
 * only reset once per idempotency key.
 *
 * Security note: In production, verify a webhook signature (HMAC-SHA256).
 * Omitted here as per assignment scope.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { webhookSchema } from '@/lib/validation';
import { broadcastQuotaReset } from '@/lib/sse';

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const parsed = webhookSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const { idempotencyKey, action, providerId } = parsed.data;

  // ── Idempotency check (atomic insert) ────────────────────────────────────────
  // If the key already exists, Prisma throws P2002 (unique constraint violation).
  // This is atomic — no TOCTOU race condition.
  try {
    await prisma.webhookEvent.create({
      data: {
        id: idempotencyKey,
        action,
        metadata: providerId !== undefined ? { providerId } : {},
      },
    });
  } catch (err: unknown) {
    const prismaError = err as { code?: string };
    if (prismaError?.code === 'P2002') {
      // Already processed — return success without side effects
      return NextResponse.json({
        success: true,
        message: 'Already processed (idempotent no-op).',
        idempotent: true,
      });
    }
    throw err;
  }

  // ── Execute action ────────────────────────────────────────────────────────────
  if (action === 'reset_quota') {
    let affectedIds: number[];

    if (providerId !== undefined) {
      // Reset a single provider
      await prisma.provider.update({
        where: { id: providerId },
        data: { monthlyQuota: 10 },
      });
      affectedIds = [providerId];
    } else {
      // Reset ALL providers
      await prisma.provider.updateMany({
        data: { monthlyQuota: 10 },
      });
      const all = await prisma.provider.findMany({
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      affectedIds = all.map((p: { id: number }) => p.id);
    }

    // Notify dashboards
    broadcastQuotaReset({ providerIds: affectedIds, newQuota: 10 });
  }

  return NextResponse.json({
    success: true,
    message: `Action '${action}' processed successfully.`,
    idempotent: false,
  });
}
