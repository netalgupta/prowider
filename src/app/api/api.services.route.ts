import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const services = await prisma.service.findMany({
      orderBy: { id: 'asc' },
      select: { id: true, name: true },
    });
    return NextResponse.json(services);
  } catch (err) {
    console.error('[GET /api/services] Error:', err);
    return NextResponse.json(
      { error: 'Failed to fetch services' },
      { status: 500 },
    );
  }
}
