import { NextRequest, NextResponse } from 'next/server';
import { createLeadSchema } from '@/lib/validation';
import { createLead } from '@/lib/leads';

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON body' },
      { status: 400 },
    );
  }

  // Validate input
  const parsed = createLeadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  try {
    const result = await createLead(parsed.data);

    return NextResponse.json(
      {
        success: true,
        leadId: result.leadId,
        assignedProviders: result.assignedProviderIds,
        assignedCount: result.assignedCount,
        createdAt: result.createdAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (err: unknown) {
    const error = err as NodeJS.ErrnoException;

    if (error.code === 'DUPLICATE_LEAD') {
      return NextResponse.json(
        { error: 'A lead for this phone number and service already exists.' },
        { status: 409 },
      );
    }

    if (error.message?.includes('exhausted their monthly quota')) {
      return NextResponse.json(
        { error: error.message },
        { status: 422 },
      );
    }

    console.error('[POST /api/leads] Unexpected error:', err);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 },
    );
  }
}
