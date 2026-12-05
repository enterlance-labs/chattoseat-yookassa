// Prisma 7 не читает datasource.url из schema.prisma: адрес БД для CLI задаётся здесь.
if (process.env.NODE_ENV !== 'production') {
  require('./src/config/load-env-file');
}
import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    // prisma generate обязан работать в чистом клоне без .env.
    url: process.env.DATABASE_URL ?? '',
  },
});
