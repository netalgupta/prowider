import { NextResponse } from 'next/server';
import { getProvidersWithAssignments } from '@/lib/leads';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const providers = await getProvidersWithAssignments();
    return NextResponse.json(providers);
  } catch (err) {
    console.error('[GET /api/providers] Error:', err);
    return NextResponse.json(
      { error: 'Failed to fetch providers' },
      { status: 500 },
    );
  }
}
