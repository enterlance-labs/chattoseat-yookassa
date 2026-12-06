import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

// Генератор "prisma-client" (Prisma 7) больше не читает datasource.url из
// schema.prisma и не умеет соединяться с базой сам по себе — конструктору
// обязательно нужен драйвер-адаптер. Строку подключения по-прежнему берём
// напрямую из process.env.DATABASE_URL, как и раньше.
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleDestroy
{
  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
    });
  }

  // Prisma connects on the first legacy booking query. The independent finance
  // demo ledger can start and serve the showroom without a running PostgreSQL.

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
