export interface Env {
  NODE_ENV: string;
  PORT: number;
  DATABASE_URL: string;
  WEB_ORIGINS: string[];
}

export function loadEnv(source: NodeJS.ProcessEnv): Env {
  const databaseUrl = source.DATABASE_URL?.trim();
  if (!databaseUrl) throw new Error('DATABASE_URL не задан');
  const port = Number(source.PORT ?? 3001);
  if (!Number.isInteger(port) || port <= 0)
    throw new Error('PORT должен быть положительным целым числом');
  return {
    NODE_ENV: source.NODE_ENV ?? 'development',
    PORT: port,
    DATABASE_URL: databaseUrl,
    WEB_ORIGINS: (source.WEB_PUBLIC_URL ?? 'http://localhost:5173')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  };
}
