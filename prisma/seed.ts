import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Starting seed...');

  // ─── Services ───────────────────────────────────────────────────────────────
  const serviceData = [
    { id: 1, name: 'Service 1' },
    { id: 2, name: 'Service 2' },
    { id: 3, name: 'Service 3' },
  ];

  for (const service of serviceData) {
    await prisma.service.upsert({
      where: { id: service.id },
      update: { name: service.name },
      create: service,
    });
  }
  console.log('✅ Services seeded');

  // ─── Providers ──────────────────────────────────────────────────────────────
  for (let i = 1; i <= 8; i++) {
    await prisma.provider.upsert({
      where: { id: i },
      update: {},
      create: {
        id: i,
        name: `Provider ${i}`,
        monthlyQuota: 10,
        leadsReceived: 0,
      },
    });
  }
  console.log('✅ Providers seeded (8 providers, quota=10 each)');

  // ─── Allocation States ───────────────────────────────────────────────────────
  // One row per service — persists the round-robin pool pointer
  for (let serviceId = 1; serviceId <= 3; serviceId++) {
    await prisma.allocationState.upsert({
      where: { serviceId },
      update: {},
      create: { serviceId, poolIndex: 0 },
    });
  }
  console.log('✅ Allocation states initialized (pointer=0 for all services)');

  console.log('🎉 Seed complete');
}

main()
  .catch((err) => {
    console.error('Seed error:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
