import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

// Генератор "prisma-client" (Prisma 7) больше не читает datasource.url из
// schema.prisma и не умеет соединяться с базой сам по себе — конструктору
// обязательно нужен драйвер-адаптер. Строку подключения по-прежнему берём
// напрямую из process.env.DATABASE_URL, как и раньше.
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
