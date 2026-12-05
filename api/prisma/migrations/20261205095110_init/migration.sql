-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('awaiting_payment', 'needs_check', 'paid', 'canceled', 'expired');

-- CreateTable
CREATE TABLE "bookings" (
    "id" TEXT NOT NULL,
    "profile_id" TEXT NOT NULL,
    "event_id" TEXT NOT NULL,
    "seats" INTEGER NOT NULL,
    "amount_kopecks" INTEGER NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'awaiting_payment',
    "request_key" TEXT NOT NULL,
    "contact" TEXT,
    "payment_id" TEXT,
    "payment_url" TEXT,
    "payment_status" TEXT,
    "hold_until" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "bookings_payment_id_key" ON "bookings"("payment_id");

-- CreateIndex
CREATE INDEX "bookings_profile_id_event_id_idx" ON "bookings"("profile_id", "event_id");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_profile_id_request_key_key" ON "bookings"("profile_id", "request_key");
