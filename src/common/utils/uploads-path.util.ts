import * as fs from 'fs';
import * as path from 'path';

/**
 * Resolves a single authoritative uploads root directory shared by
 * static file serving (main.ts) and file writers (users.service.ts, etc.).
 */
export function resolveUploadsRoot(): string {
  const candidates = [
    path.join(process.cwd(), 'apps', 'api', 'uploads'),
    path.join(process.cwd(), 'uploads'),
    path.resolve(__dirname, '..', '..', '..', 'uploads'),
    path.resolve(__dirname, '..', '..', 'uploads'),
  ];

  const existing = candidates.find((dir) => fs.existsSync(dir));
  if (existing) {
    return existing;
  }

  // If running from monorepo root, prefer apps/api/uploads; otherwise process.cwd()/uploads
  const monorepoApiDir = path.join(process.cwd(), 'apps', 'api');
  const fallback = fs.existsSync(monorepoApiDir)
    ? path.join(monorepoApiDir, 'uploads')
    : path.join(process.cwd(), 'uploads');

  fs.mkdirSync(fallback, { recursive: true });
  return fallback;
}
