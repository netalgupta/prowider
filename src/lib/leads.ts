/**
 * Lead service — reusable business logic for creating and fetching leads.
 * Kept separate from API route handlers so it can be called from test routes,
 * bulk generation, etc. without HTTP round-trips.
 */

import { prisma } from './prisma';
import { allocateLeadProviders } from './allocation';
import { broadcastLeadAssigned } from './sse';

export interface CreateLeadInput {
  name: string;
  phone: string;
  city: string;
  serviceId: number;
  description: string;
}

export interface CreateLeadResult {
  leadId: number;
  assignedProviderIds: number[];
  assignedCount: number;
  createdAt: Date;
}

/**
 * Create a lead and allocate providers in one atomic operation.
 *
 * Throws with code 'DUPLICATE_LEAD' if the phone+service combination
 * already exists (enforced at DB level via @@unique constraint).
 */
export async function createLead(
  input: CreateLeadInput,
): Promise<CreateLeadResult> {
  const { name, phone, city, serviceId, description } = input;

  // Create the lead — DB constraint enforces phone+serviceId uniqueness
  let lead: { id: number; createdAt: Date };
  try {
    lead = await prisma.lead.create({
      data: { name, phone, city, serviceId, description },
      select: { id: true, createdAt: true },
    });
  } catch (err: unknown) {
    const prismaError = err as { code?: string };
    if (prismaError?.code === 'P2002') {
      const duplicate = new Error(
        'A lead for this phone number and service already exists.',
      );
      (duplicate as NodeJS.ErrnoException).code = 'DUPLICATE_LEAD';
      throw duplicate;
    }
    throw err;
  }

  // Allocate providers (inside its own transaction with locking)
  const { assignedProviderIds, count } = await allocateLeadProviders(
    lead.id,
    serviceId,
  );

  // Fetch service name for the SSE broadcast payload
  const service = await prisma.service.findUnique({
    where: { id: serviceId },
    select: { name: true },
  });

  // Broadcast to all connected SSE clients (non-blocking fire-and-forget)
  broadcastLeadAssigned({
    leadId: lead.id,
    serviceId,
    serviceName: service?.name ?? `Service ${serviceId}`,
    providerIds: assignedProviderIds,
  });

  return {
    leadId: lead.id,
    assignedProviderIds,
    assignedCount: count,
    createdAt: lead.createdAt,
  };
}

/**
 * Fetch all providers with their full assignment history.
 * Used by the dashboard and the GET /api/providers endpoint.
 */
export async function getProvidersWithAssignments() {
  return prisma.provider.findMany({
    orderBy: { id: 'asc' },
    include: {
      assignments: {
        orderBy: { assignedAt: 'desc' },
        include: {
          lead: {
            select: {
              id: true,
              name: true,
              phone: true,
              city: true,
              description: true,
              createdAt: true,
              service: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
  });
}
