import {
  BadRequestException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProfilesService } from '../profiles/profiles.service';
import { FinanceService } from './finance.service';
import { FinanceChatService } from './finance-chat.service';
import { MerchantSettingsService } from './merchant-settings.service';

describe('merchant settings privacy and profile boundaries', () => {
  const originalEnv = { ...process.env };
  let directory: string;
  let profiles: ProfilesService;
  let settings: MerchantSettingsService;
  const tokenA = 'demo-secret-dvizh-token-12345';
  const tokenB = 'demo-secret-studio-token-67890';
  const update = (extra: Record<string, unknown> = {}) => ({
    profileId: 'dvizh',
    name: 'Мой магазин',
    kind: 'Интернет-магазин',
    ...extra,
  });

  beforeEach(async () => {
    delete process.env.YOOKASSA_MCP_TOKEN;
    delete process.env.YOOKASSA_MCP_TOKEN_DVIZH;
    delete process.env.YOOKASSA_MCP_TOKEN_STUDIO;
    delete process.env.MCP_SETTINGS_ENCRYPTION_KEY;
    directory = await mkdtemp(join(tmpdir(), 'paypulse-settings-'));
    profiles = new ProfilesService();
    settings = new MerchantSettingsService(profiles, {
      directory,
      now: () => new Date('2026-12-06T04:30:00.000Z'),
    });
  });
  afterEach(async () => {
    process.env = { ...originalEnv };
    await rm(directory, { recursive: true, force: true });
  });

  it('encrypts isolated profile tokens with a private persistent server key and never puts them in public metadata', async () => {
    const saved = await settings.update(
      update({ mcpToken: `  ${tokenA}  `, gatewayId: 'gateway-a' }),
    );
    expect(saved).toMatchObject({
      profileId: 'dvizh',
      name: 'Мой магазин',
      mcp: {
        configured: true,
        source: 'profile',
        gatewayId: 'gateway-a',
        updatedAt: '2026-12-06T04:30:00.000Z',
      },
    });
    expect((await settings.get('studio')).mcp).toMatchObject({
      configured: false,
      source: 'none',
    });
    expect(JSON.stringify(await settings.list())).not.toContain(tokenA);
    expect(JSON.stringify(saved)).not.toMatch(
      /encryptedToken|ciphertext|mcpToken/,
    );
    const stored = await readFile(
      join(directory, 'merchant-settings.v1.json'),
      'utf8',
    );
    expect(stored).not.toContain(tokenA);
    expect(stored).toContain('aes-256-gcm');
    expect(
      (await stat(join(directory, 'merchant-settings.v1.json'))).mode & 0o777,
    ).toBe(0o600);
    expect(
      (await stat(join(directory, 'merchant-settings.key'))).mode & 0o777,
    ).toBe(0o600);
    const restarted = new MerchantSettingsService(profiles, { directory });
    expect(
      await restarted.credentialsForCheck({ profileId: 'dvizh' }),
    ).toMatchObject({ token: tokenA, gatewayId: 'gateway-a' });
    await settings.update({
      profileId: 'studio',
      name: 'Практика',
      kind: 'Онлайн-школа',
      mcpToken: tokenB,
    });
    expect(
      await settings.credentialsForCheck({ profileId: 'dvizh' }),
    ).toMatchObject({ token: tokenA });
    expect(
      await settings.credentialsForCheck({ profileId: 'studio' }),
    ).toMatchObject({ token: tokenB });
  });

  it('keeps a saved token for blank input and distinguishes an omitted gateway from an explicit no-header override', async () => {
    profiles.get('dvizh').payment.gatewayId = 'configured-gateway';
    expect((await settings.get('dvizh')).mcp.gatewayId).toBe(
      'configured-gateway',
    );
    await settings.update(
      update({ mcpToken: tokenA, gatewayId: 'saved-gateway' }),
    );
    await settings.update(
      update({ name: 'Переименованный магазин', mcpToken: '   ' }),
    );
    expect(
      await settings.credentialsForCheck({ profileId: 'dvizh' }),
    ).toMatchObject({ token: tokenA, gatewayId: 'saved-gateway' });
    await settings.update(update({ gatewayId: null }));
    expect(
      await settings.credentialsForCheck({ profileId: 'dvizh' }),
    ).toMatchObject({ token: tokenA, gatewayId: null });
    expect((await settings.get('dvizh')).mcp.gatewayId).toBeNull();
  });

  it('uses profile and shared environment tokens as fallback without overwriting the environment', async () => {
    process.env.YOOKASSA_MCP_TOKEN = 'shared-environment-token';
    process.env.YOOKASSA_MCP_TOKEN_DVIZH = 'profile-environment-token';
    expect((await settings.get('dvizh')).mcp).toMatchObject({
      configured: true,
      source: 'environment',
      updatedAt: null,
    });
    expect(
      await settings.credentialsForCheck({ profileId: 'dvizh' }),
    ).toMatchObject({ token: 'profile-environment-token' });
    expect(
      await settings.credentialsForCheck({ profileId: 'studio' }),
    ).toMatchObject({ token: 'shared-environment-token' });
    await settings.update(update({ mcpToken: tokenA }));
    expect(
      await settings.credentialsForCheck({ profileId: 'dvizh' }),
    ).toMatchObject({ token: tokenA });
    expect(
      await settings.credentialsForCheck({ profileId: 'studio' }),
    ).toMatchObject({ token: 'shared-environment-token' });
    expect(process.env.YOOKASSA_MCP_TOKEN_DVIZH).toBe(
      'profile-environment-token',
    );
  });

  it('reflects merchant presentation in snapshots and both profile lists without changing finance rules or exposing secrets', async () => {
    const finance = new FinanceService(profiles, { directory }, settings);
    const original = await finance.snapshot();
    await settings.update(update({ mcpToken: tokenA }));
    const snapshot = await finance.snapshot();
    expect(snapshot.profile).toMatchObject({
      name: 'Мой магазин',
      kind: 'Интернет-магазин',
      initials: 'ММ',
      rules: original.profile.rules,
    });
    expect(
      snapshot.profiles.find((profile) => profile.id === 'dvizh')?.name,
    ).toBe('Мой магазин');
    expect(
      (await finance.snapshot('studio')).profiles.find(
        (profile) => profile.id === 'dvizh',
      )?.initials,
    ).toBe('ММ');
    expect(snapshot.connection.configured).toBe(true);
    expect(snapshot.audit).toEqual(original.audit);
    expect(JSON.stringify(snapshot)).not.toContain(tokenA);
    const chat = new FinanceChatService(finance, {
      runAgentTurn: async (input) => {
        expect(JSON.stringify(input)).not.toContain(tokenA);
        expect(
          JSON.stringify(
            await input.executeTool({ name: 'audit_finance', args: {} }),
          ),
        ).not.toContain(tokenA);
        return { reply: 'Данные магазина проверены', model: 'privacy-test' };
      },
    });
    expect(
      JSON.stringify(
        await chat.reply({
          profileId: 'dvizh',
          messages: [{ role: 'user', content: 'Аудит' }],
        }),
      ),
    ).not.toContain(tokenA);
    const restarted = new MerchantSettingsService(profiles, { directory });
    expect((await restarted.get('dvizh')).name).toBe('Мой магазин');
  });

  it('rejects invalid updates atomically and never echoes supplied tokens in validation errors', async () => {
    await settings.update(update({ mcpToken: tokenA }));
    const file = join(directory, 'merchant-settings.v1.json');
    const before = await readFile(file, 'utf8');
    const invalid = [
      update({ mcpToken: `${tokenB}\ninjected` }),
      update({ mcpToken: 'short' }),
      update({ mcpToken: 'a'.repeat(8193) }),
      update({ gatewayId: 'gateway\nheader' }),
      update({ unexpected: tokenB }),
      update({ name: '' }),
      { name: 'Нет профиля', kind: 'Магазин', mcpToken: tokenB },
    ];
    for (const input of invalid) {
      await expect(settings.update(input)).rejects.toThrow(BadRequestException);
      try {
        await settings.update(input);
      } catch (error) {
        expect(String(error)).not.toContain(tokenB);
      }
    }
    await expect(
      settings.update(update({ profileId: 'missing', mcpToken: tokenB })),
    ).rejects.toThrow(NotFoundException);
    expect(await readFile(file, 'utf8')).toBe(before);
    expect(
      await settings.credentialsForCheck({ profileId: 'dvizh' }),
    ).toMatchObject({ token: tokenA });
  });

  it('supports an external encryption key and rejects profile-swapped ciphertext without rewriting private data', async () => {
    process.env.MCP_SETTINGS_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString(
      'base64',
    );
    await settings.update(update({ mcpToken: tokenA }));
    await settings.update({
      profileId: 'studio',
      name: 'Практика',
      kind: 'Онлайн-школа',
      mcpToken: tokenB,
    });
    const restarted = new MerchantSettingsService(profiles, { directory });
    expect(
      await restarted.credentialsForCheck({ profileId: 'studio' }),
    ).toMatchObject({ token: tokenB });
    const file = join(directory, 'merchant-settings.v1.json');
    const stored = JSON.parse(await readFile(file, 'utf8'));
    stored.profiles.studio.encryptedToken =
      stored.profiles.dvizh.encryptedToken;
    const damaged = JSON.stringify(stored);
    await writeFile(file, damaged);
    const corrupted = new MerchantSettingsService(profiles, { directory });
    await expect(corrupted.get('studio')).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(await readFile(file, 'utf8')).toBe(damaged);
  });

  it('does not save metadata or credentials when an external encryption key is invalid', async () => {
    process.env.MCP_SETTINGS_ENCRYPTION_KEY = 'invalid-external-key-secret';
    await expect(settings.update(update({ mcpToken: tokenA }))).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect((await settings.get('dvizh')).name).toBe('DVIZH STORE');
    await expect(
      readFile(join(directory, 'merchant-settings.v1.json')),
    ).rejects.toMatchObject({ code: 'ENOENT' });
    try {
      await settings.update(update({ mcpToken: tokenA }));
    } catch (error) {
      expect(String(error)).not.toContain('invalid-external-key-secret');
      expect(String(error)).not.toContain(tokenA);
    }
  });
});
