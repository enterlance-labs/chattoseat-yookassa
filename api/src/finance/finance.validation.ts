import { BadRequestException } from '@nestjs/common';
import type { FinanceAction, FinanceRules } from './finance.types';

export function record(
  value: unknown,
  label = 'body',
): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new BadRequestException(`${label}: ожидается объект`);
  return value as Record<string, unknown>;
}

export function onlyKeys(input: Record<string, unknown>, keys: string[]): void {
  const unexpected = Object.keys(input).filter((key) => !keys.includes(key));
  if (unexpected.length)
    throw new BadRequestException(
      `Неизвестные параметры: ${unexpected.join(', ')}`,
    );
}

export function nonEmptyString(
  value: unknown,
  label: string,
  maximum = 160,
): string {
  if (typeof value !== 'string' || !value.trim() || value.length > maximum)
    throw new BadRequestException(
      `${label}: ожидается непустая строка до ${maximum} символов`,
    );
  return value.trim();
}

export function integer(
  value: unknown,
  label: string,
  min: number,
  max: number,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > max
  )
    throw new BadRequestException(
      `${label}: ожидается целое число от ${min} до ${max}`,
    );
  return value;
}

export function profileId(value?: unknown): string {
  if (value === undefined) return 'dvizh';
  const id = nonEmptyString(value, 'profileId', 48);
  if (!/^[a-z][a-z0-9-]*$/.test(id))
    throw new BadRequestException('profileId: неверный формат');
  return id;
}

export function orderIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 50)
    throw new BadRequestException(
      'orderIds: ожидается от 1 до 50 идентификаторов',
    );
  const ids = value.map((id) => nonEmptyString(id, 'orderIds'));
  if (new Set(ids).size !== ids.length)
    throw new BadRequestException(
      'orderIds: идентификаторы не должны повторяться',
    );
  return ids;
}

export function rules(input: Record<string, unknown>): FinanceRules {
  return {
    minAmountKopecks: integer(
      input.minAmountKopecks,
      'minAmountKopecks',
      100,
      100_000_000,
    ),
    maxDiscountPercent: integer(
      input.maxDiscountPercent,
      'maxDiscountPercent',
      0,
      50,
    ),
    invoiceTtlHours: integer(input.invoiceTtlHours, 'invoiceTtlHours', 1, 168),
  };
}

export function parseAction(value: unknown): FinanceAction {
  const input = record(value);
  const id = profileId(input.profileId);
  switch (input.intent) {
    case 'prepare_invoices':
      onlyKeys(input, ['profileId', 'intent', 'orderIds', 'discountPercent']);
      return {
        intent: input.intent,
        profileId: id,
        orderIds: orderIds(input.orderIds),
        discountPercent: integer(
          input.discountPercent,
          'discountPercent',
          0,
          50,
        ),
      };
    case 'confirm_invoice':
    case 'simulate_payment':
      onlyKeys(input, ['profileId', 'intent', 'invoiceId']);
      return {
        intent: input.intent,
        profileId: id,
        invoiceId: nonEmptyString(input.invoiceId, 'invoiceId'),
      };
    case 'approve_refund':
      onlyKeys(input, ['profileId', 'intent', 'orderId']);
      return {
        intent: input.intent,
        profileId: id,
        orderId: nonEmptyString(input.orderId, 'orderId'),
      };
    case 'update_rules':
      onlyKeys(input, [
        'profileId',
        'intent',
        'minAmountKopecks',
        'maxDiscountPercent',
        'invoiceTtlHours',
      ]);
      return { intent: input.intent, profileId: id, ...rules(input) };
    default:
      throw new BadRequestException(
        'Неизвестное действие финансового контролёра',
      );
  }
}
