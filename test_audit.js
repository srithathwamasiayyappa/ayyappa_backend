const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  console.log('--- Connecting to Prisma DB ---');
  try {
    const cats = await prisma.contentCategory.findMany({
      include: {
        translations: true,
        subcategories: true
      }
    });
    console.log(`ContentCategory Total: ${cats.length}`);
    for (const c of cats) {
      console.log(`[Category #${c.id}] slug=${c.slug}, parentId=${c.parentId}, titles:`, c.translations.map(t => `${t.languageId}:${t.title}`).join(', '));
    }

    const contentCount = await prisma.devotionalContent.count();
    console.log(`\nDevotionalContent Total: ${contentCount}`);

    const services = await prisma.categoryService.findMany();
    console.log(`\nCategoryServices Total: ${services.length}`);
    for (const s of services) {
      console.log(`[Service #${s.id}] serviceId=${s.serviceId}, title="${s.title}", url="${s.url}"`);
    }

    // Check if any other tables exist like deities, deity_forms, etc.
    const allTables = await prisma.$queryRawUnsafe(`SHOW TABLES;`);
    console.log('\nAll MySQL Tables:', allTables);
  } catch (e) {
    console.error('Error during audit:', e);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
