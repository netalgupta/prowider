/**
 * Lead Allocation Engine
 *
 * Business rules (from spec):
 *   Service 1 → Provider 1 mandatory  | pool: [2, 3, 4] | slots from pool: 2
 *   Service 2 → Provider 5 mandatory  | pool: [6, 7, 8] | slots from pool: 2
 *   Service 3 → Provider 1+4 mandatory | pool: [2,3,5,6,7,8] | slots from pool: 1
 *
 * Each lead receives exactly 3 provider assignments.
 *
 * Concurrency strategy:
 *   1. PostgreSQL advisory lock per service (pg_advisory_xact_lock) ensures that
 *      two simultaneous leads for the SAME service cannot both advance the
 *      round-robin pointer — one serializes behind the other.
 *   2. FOR UPDATE row locks on Provider rows (sorted by ID to prevent deadlocks)
 *      ensure that cross-service concurrent allocations cannot race on the same
 *      provider's quota.
 *   3. RepeatableRead isolation prevents phantom reads within the transaction.
 *   4. All reads, writes, and pointer advancement happen inside one atomic
 *      transaction — commit or rollback, never partial state.
 */

import { prisma } from './prisma';

// ─── Configuration ────────────────────────────────────────────────────────────

/** Provider IDs that are always assigned for a given service (if quota allows). */
export const MANDATORY_PROVIDERS: Record<number, number[]> = {
  1: [1],       // Service 1 → Provider 1
  2: [5],       // Service 2 → Provider 5
  3: [1, 4],    // Service 3 → Provider 1 AND Provider 4
};

/** Eligible pool for fair round-robin distribution, per service. */
export const ELIGIBLE_POOLS: Record<number, number[]> = {
  1: [2, 3, 4],
  2: [6, 7, 8],
  3: [2, 3, 5, 6, 7, 8],
};

/** Total required provider assignments per lead = 3. */
const TOTAL_ASSIGNMENTS = 3;

// ─── Types ────────────────────────────────────────────────────────────────────

export interface AllocationResult {
  assignedProviderIds: number[];
  /** Number of assigned providers (may be < 3 only if quota is globally exhausted). */
  count: number;
}

// ─── Main Export ──────────────────────────────────────────────────────────────

/**
 * Allocate exactly 3 providers to a lead, using mandatory + round-robin rules.
 *
 * This function is safe to call concurrently. All state mutations are inside
 * a single database transaction protected by advisory and row-level locks.
 */
export async function allocateLeadProviders(
  leadId: number,
  serviceId: number,
): Promise<AllocationResult> {
  const mandatory = MANDATORY_PROVIDERS[serviceId];
  const pool = ELIGIBLE_POOLS[serviceId];

  if (!mandatory || !pool) {
    throw new Error(`Unknown serviceId: ${serviceId}`);
  }

  // All provider IDs we need to consider (sorted ascending to prevent deadlocks)
  const allProviderIds = [...new Set([...mandatory, ...pool])].sort(
    (a, b) => a - b,
  );

  return prisma.$transaction(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    async (tx: any) => {
      // ── Step 1: Advisory lock — serializes allocations for this service ──────
      // pg_advisory_xact_lock(key) blocks until no other transaction holds it.
      // The lock is automatically released when the transaction ends.
      // We use serviceId as the key (small integer, safe for advisory locks).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${serviceId})`;

      // ── Step 2: FOR UPDATE on AllocationState ─────────────────────────────
      // Belt-and-suspenders: also lock the state row itself.
      await tx.$executeRaw`
        SELECT id FROM allocation_states WHERE service_id = ${serviceId} FOR UPDATE
      `;

      const allocationState = await tx.allocationState.findUnique({
        where: { serviceId },
      });
      if (!allocationState) {
        throw new Error(
          `AllocationState not found for serviceId ${serviceId}. Did you run the seed?`,
        );
      }

      // ── Step 3: FOR UPDATE on all relevant providers (sorted = no deadlock) ─
      for (const pid of allProviderIds) {
        await tx.$executeRaw`SELECT id FROM providers WHERE id = ${pid} FOR UPDATE`;
      }

      const providers: { id: number; monthlyQuota: number }[] = await tx.provider.findMany({
        where: { id: { in: allProviderIds } },
        select: { id: true, monthlyQuota: true },
      });

      const quotaMap = new Map<number, number>(providers.map((p: { id: number; monthlyQuota: number }) => [p.id, p.monthlyQuota]));

      // ── Step 4: Assign mandatory providers (skip if at quota) ────────────────
      const assignedIds: number[] = [];

      for (const pid of mandatory) {
        const quota = quotaMap.get(pid) ?? 0;
        if (quota > 0) {
          assignedIds.push(pid);
        }
      }

      // ── Step 5: Fill remaining slots from pool via round-robin ───────────────
      const slotsNeeded = TOTAL_ASSIGNMENTS - assignedIds.length;
      const { picked, newPointer } = roundRobinPick(
        pool,
        slotsNeeded,
        allocationState.poolIndex,
        quotaMap,
        new Set(assignedIds),
      );

      assignedIds.push(...picked);

      if (assignedIds.length === 0) {
        throw new Error(
          'Cannot allocate lead: all eligible providers have exhausted their monthly quota.',
        );
      }

      // ── Step 6: Create LeadAssignment rows ────────────────────────────────────
      await tx.leadAssignment.createMany({
        data: assignedIds.map((pid) => ({ leadId, providerId: pid })),
        skipDuplicates: true, // belt-and-suspenders for the @@unique constraint
      });

      // ── Step 7: Decrement quotas + increment leadsReceived ────────────────────
      // Done in sorted order to maintain consistency with the FOR UPDATE ordering.
      for (const pid of [...assignedIds].sort((a, b) => a - b)) {
        await tx.provider.update({
          where: { id: pid },
          data: {
            monthlyQuota: { decrement: 1 },
            leadsReceived: { increment: 1 },
          },
        });
      }

      // ── Step 8: Advance round-robin pointer ───────────────────────────────────
      await tx.allocationState.update({
        where: { serviceId },
        data: { poolIndex: newPointer },
      });

      return {
        assignedProviderIds: assignedIds,
        count: assignedIds.length,
      };
    },
    {
      isolationLevel: 'RepeatableRead' as const,
      timeout: 15_000,
    },
  );
}

// ─── Round-Robin Implementation ───────────────────────────────────────────────

/**
 * Select `slotsNeeded` providers from `pool` starting at `pointer`,
 * skipping providers that are in `exclude` or have quota ≤ 0.
 *
 * The new pointer is positioned immediately after the last picked provider,
 * ensuring the next allocation continues from where this one left off.
 *
 * This is a pure function — all state is passed in, making it fully testable.
 *
 * @example
 * // Pool [2,3,4], need 2, pointer=0
 * // → picks [2,3], newPointer=2
 *
 * // Pool [2,3,4], need 2, pointer=2
 * // → picks [4,2], newPointer=1 (wraps)
 */
function roundRobinPick(
  pool: number[],
  slotsNeeded: number,
  pointer: number,
  quotaMap: Map<number, number>,
  exclude: Set<number>,
): { picked: number[]; newPointer: number } {
  if (pool.length === 0 || slotsNeeded <= 0) {
    return { picked: [], newPointer: pointer };
  }

  const picked: number[] = [];
  let lastPickedIndex = -1;
  let checked = 0;

  while (picked.length < slotsNeeded && checked < pool.length) {
    const actualIdx = (pointer + checked) % pool.length;
    const providerId = pool[actualIdx];

    const hasQuota = (quotaMap.get(providerId) ?? 0) > 0;
    const notExcluded = !exclude.has(providerId);

    if (hasQuota && notExcluded) {
      picked.push(providerId);
      lastPickedIndex = actualIdx;
    }

    checked++;
  }

  // Advance pointer past all providers we picked (or attempted)
  // If nothing was picked, pointer stays put — don't lose position
  const newPointer =
    lastPickedIndex >= 0
      ? (lastPickedIndex + 1) % pool.length
      : pointer;

  return { picked, newPointer };
}
