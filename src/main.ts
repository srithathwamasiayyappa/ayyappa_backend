import * as dotenv from 'dotenv';
dotenv.config();

import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import * as express from 'express';
import * as path from 'path';
import * as fs from 'fs';

function buildAllowedCorsOrigins(): Set<string> {
  const configured = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const defaults = [
    'https://saranamayyappa.in',
    'https://www.saranamayyappa.in',
    'https://admin.saranamayyappa.in',
    'https://sannidhi.saranamayyappa.in',
  ];

  if (process.env.NODE_ENV !== 'production') {
    defaults.push(
      'http://localhost:3000',
      'http://localhost:3001',
      'http://localhost:3002',
      'http://localhost:8081',
      'http://127.0.0.1:3000',
      'http://127.0.0.1:3001',
      'http://127.0.0.1:3002',
    );
  }

  return new Set(configured.length > 0 ? configured : defaults);
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const allowedOrigins = buildAllowedCorsOrigins();

  app.enableCors({
    origin: (origin, callback) => {
      // Allow native mobile apps / curl / server-to-server calls without an Origin header
      if (!origin) {
        return callback(null, true);
      }
      if (allowedOrigins.has(origin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${origin} is not allowed by CORS`), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Accept'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.setGlobalPrefix('api/v1');

  // Support payload limit up to 20MB for image data
  app.use(express.json({ limit: '20mb' }));
  app.use(express.urlencoded({ limit: '20mb', extended: true }));

  // Find authoritative uploads directory
  const candidates = [
    path.join(process.cwd(), 'apps', 'api', 'uploads'),
    path.join(__dirname, '..', '..', 'uploads'),
    path.join(__dirname, '..', 'uploads'),
    path.join(process.cwd(), 'uploads'),
  ];
  const uploadsDir = candidates.find((dir) => fs.existsSync(dir)) || candidates[0];
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  app.use('/uploads', express.static(uploadsDir));
  app.use('/api/v1/uploads', express.static(uploadsDir));
  app.use('/images', express.static(uploadsDir));
  app.use('/api/v1/images', express.static(uploadsDir));

  const port = Number(process.env.PORT) || 4001;
  await app.listen(port);
  console.log(`Saranam Ayyappa API running on http://localhost:${port} with prefix /api/v1`);
  console.log(`Serving static uploads from: ${uploadsDir}`);
}

bootstrap();
