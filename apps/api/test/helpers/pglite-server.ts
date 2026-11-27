import { fork } from 'node:child_process';
import * as path from 'node:path';

export interface PGliteServerHandle {
  port: number;
  databaseUrl: string;
  close: () => Promise<void>;
}

/**
 * Launches PGlite in a clean Node child process so Jest's VM sandbox never blocks
 * PGlite WASM/fsBundle dynamic loading, while PrismaClient executes real PostgreSQL queries
 * over a local TCP wire-protocol socket.
 */
export async function startPGliteServer(migrationSqlPath?: string): Promise<PGliteServerHandle> {
  const childPath = path.resolve(__dirname, 'pglite-child.cjs');
  const args = migrationSqlPath ? [migrationSqlPath] : [];
  const child = fork(childPath, args, { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });

  const port = await new Promise<number>((resolve, reject) => {
    let stderr = '';
    child.stderr?.on('data', (d) => {
      stderr += d.toString();
    });
    child.on('message', (msg: { ready?: boolean; port?: number }) => {
      if (msg.ready && msg.port) resolve(msg.port);
    });
    child.on('exit', (code) => {
      reject(new Error(`PGlite child exited early (${code}): ${stderr}`));
    });
  });

  const databaseUrl = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?schema=public&connection_limit=1&sslmode=disable`;

  return {
    port,
    databaseUrl,
    close: async () => {
      child.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        child.once('exit', () => resolve());
        setTimeout(() => {
          child.kill('SIGKILL');
          resolve();
        }, 2000);
      });
    },
  };
}

export function getInitialMigrationPath(): string {
  return path.resolve(__dirname, '../../prisma/migrations/202611270001_init/migration.sql');
}
