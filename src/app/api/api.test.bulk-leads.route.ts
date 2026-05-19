/**
 * Test endpoint — generates 10 leads simultaneously to stress-test the
 * allocation engine's concurrency safety.
 *
 * Uses Promise.allSettled so partial failures don't mask successes.
 * Each lead gets a unique phone number so duplicate-lead constraints
 * don't interfere with the concurrency test.
 */

import { NextResponse } from 'next/server';
import { createLead } from '@/lib/leads';

export const dynamic = 'force-dynamic';

// Service IDs to cycle through for the bulk test
const SERVICES = [1, 2, 3];

// City names for variety
const CITIES = ['Mumbai', 'Delhi', 'Bangalore', 'Chennai', 'Hyderabad'];

export async function POST() {
  const timestamp = Date.now();

  // Build 10 unique leads (unique phone per run via timestamp suffix)
  const leadInputs = Array.from({ length: 10 }, (_, i) => {
    const serviceId = SERVICES[i % SERVICES.length];
    // Generate a unique 10-digit phone: last 8 digits of timestamp + 2-digit index
    const phoneSuffix = String(i).padStart(2, '0');
    const phoneBase = String(timestamp).slice(-8);
    const phone = `${phoneBase}${phoneSuffix}`;

    return {
      name: `Bulk Test User ${i + 1}`,
      phone,
      city: CITIES[i % CITIES.length],
      serviceId,
      description: `Bulk concurrency test lead #${i + 1} for Service ${serviceId}`,
    };
  });

  // Fire all 10 simultaneously — this is the concurrency test
  const results = await Promise.allSettled(
    leadInputs.map((input) => createLead(input)),
  );

  const summary = results.map((result, i) => {
    if (result.status === 'fulfilled') {
      return {
        index: i + 1,
        status: 'success',
        leadId: result.value.leadId,
        assignedProviders: result.value.assignedProviderIds,
        assignedCount: result.value.assignedCount,
        service: leadInputs[i].serviceId,
      };
    } else {
      return {
        index: i + 1,
        status: 'failed',
        error: result.reason?.message ?? 'Unknown error',
        service: leadInputs[i].serviceId,
      };
    }
  });

  const successCount = summary.filter((r) => r.status === 'success').length;
  const failureCount = summary.filter((r) => r.status === 'failed').length;

  return NextResponse.json({
    message: `Bulk generation complete: ${successCount} succeeded, ${failureCount} failed.`,
    successCount,
    failureCount,
    results: summary,
  });
}
