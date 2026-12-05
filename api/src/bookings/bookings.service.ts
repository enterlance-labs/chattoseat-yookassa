import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { BookingRecord } from './booking-summary';

@Injectable()
export class BookingsService {
  constructor(private readonly prisma: PrismaService) {}

  forProfile(profileId: string): Promise<BookingRecord[]> {
    return this.prisma.booking.findMany({
      where: { profileId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        eventId: true,
        seats: true,
        amountKopecks: true,
        status: true,
        paymentId: true,
        paymentUrl: true,
        paymentStatus: true,
        holdUntil: true,
        createdAt: true,
      },
    });
  }
}
