import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { MaintenanceJobsService } from './maintenance-jobs.service';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const jobs = app.get(MaintenanceJobsService);
    const report = await jobs.runAll();
    console.log(JSON.stringify({ ok: true, report }));
  } finally {
    await app.close();
  }
}

bootstrap().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: err?.message || String(err) }));
  process.exit(1);
});
