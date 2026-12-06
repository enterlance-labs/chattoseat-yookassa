import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import {
  chmod,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import type { Profile } from '../profiles/profile';
import { ProfilesService } from '../profiles/profiles.service';
import type { MerchantSettings } from './finance.types';
import { nonEmptyString, profileId, record } from './finance.validation';

export const MERCHANT_SETTINGS_OPTIONS = Symbol('MERCHANT_SETTINGS_OPTIONS');
export interface MerchantSettingsOptions {
  directory?: string;
  now?: () => Date;
}

const sealedTokenSchema = z
  .object({
    algorithm: z.literal('aes-256-gcm'),
    iv: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/),
    tag: z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/),
    ciphertext: z
      .string()
      .min(1)
      .max(11_000)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  })
  .strict();
const merchantSchema = z
  .object({
    name: z.string().min(1).max(100),
    kind: z.string().min(1).max(120),
    gatewayId: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9._:-]+$/)
      .nullable()
      .optional(),
    encryptedToken: sealedTokenSchema.optional(),
    mcpUpdatedAt: z.iso.datetime().nullable(),
  })
  .strict();
const settingsSchema = z
  .object({
    version: z.literal(1),
    profiles: z.record(z.string().regex(/^[a-z][a-z0-9-]*$/), merchantSchema),
  })
  .strict();
type PrivateState = z.infer<typeof settingsSchema>;
type SealedToken = z.infer<typeof sealedTokenSchema>;
interface SettingsInput {
  profile: Profile;
  token?: string;
  gatewayId?: string | null;
  name?: string;
  kind?: string;
}

function safeToken(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string')
    throw new BadRequestException('mcpToken: ожидается строка');
  const token = value.trim();
  if (!token) return undefined;
  if (
    token.length < 8 ||
    token.length > 8192 ||
    !/^[\x21-\x7e]+$/.test(token)
  ) {
    throw new BadRequestException(
      'mcpToken: ожидается от 8 до 8192 печатных ASCII-символов без пробелов',
    );
  }
  return token;
}

function safeGateway(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return value;
  if (
    typeof value !== 'string' ||
    value.length > 128 ||
    !/^[A-Za-z0-9._:-]+$/.test(value)
  ) {
    throw new BadRequestException(
      'gatewayId: ожидается безопасный идентификатор до 128 символов или null',
    );
  }
  return value;
}

function merchantText(value: unknown, label: string, maximum: number): string {
  const text = nonEmptyString(value, label, maximum);
  if (
    Array.from(text).some((character) => {
      const code = character.charCodeAt(0);
      return code < 0x20 || code === 0x7f;
    })
  )
    throw new BadRequestException(`${label}: управляющие символы недопустимы`);
  return text;
}

@Injectable()
export class MerchantSettingsService {
  private readonly directory: string;
  private readonly file: string;
  private readonly keyFile: string;
  private readonly now: () => Date;
  private state?: PrivateState;
  private key?: Buffer;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly profiles: ProfilesService,
    @Optional()
    @Inject(MERCHANT_SETTINGS_OPTIONS)
    options?: MerchantSettingsOptions,
  ) {
    this.directory = resolve(
      options?.directory ?? process.env.FINANCE_DATA_DIR ?? '.data',
    );
    this.file = join(this.directory, 'merchant-settings.v1.json');
    this.keyFile = join(this.directory, 'merchant-settings.key');
    this.now = options?.now ?? (() => new Date());
  }

  private async locked<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.queue;
    let release!: () => void;
    this.queue = new Promise<void>((done) => {
      release = done;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }

  private profile(value?: unknown, required = false): Profile {
    const id = profileId(
      required ? nonEmptyString(value, 'profileId', 48) : value,
    );
    const profile = this.profiles.list().find((item) => item.id === id);
    if (!profile) throw new NotFoundException('Профиль не найден');
    return profile;
  }

  private parse(value: unknown, update: boolean): SettingsInput {
    const input = record(value);
    const allowed = update
      ? ['profileId', 'name', 'kind', 'mcpToken', 'gatewayId']
      : ['profileId', 'mcpToken', 'gatewayId'];
    // Error text deliberately contains no submitted property names or values.
    if (Object.keys(input).some((key) => !allowed.includes(key)))
      throw new BadRequestException('Неизвестные параметры настроек');
    return {
      profile: this.profile(input.profileId, true),
      token: safeToken(input.mcpToken),
      gatewayId: safeGateway(input.gatewayId),
      ...(update
        ? {
            name: merchantText(input.name, 'name', 100),
            kind: merchantText(input.kind, 'kind', 120),
          }
        : {}),
    };
  }

  private async encryptionKey(create: boolean): Promise<Buffer> {
    if (this.key) return this.key;
    try {
      const configured = process.env.MCP_SETTINGS_ENCRYPTION_KEY?.trim();
      if (configured) {
        const key = /^[0-9a-f]{64}$/i.test(configured)
          ? Buffer.from(configured, 'hex')
          : /^[A-Za-z0-9+/_-]{43}=?$/.test(configured)
            ? Buffer.from(configured, 'base64')
            : Buffer.alloc(0);
        if (key.length !== 32) throw new Error('Invalid encryption key');
        this.key = key;
        return key;
      }
      if (create) {
        await mkdir(this.directory, { recursive: true, mode: 0o700 });
        try {
          await writeFile(this.keyFile, randomBytes(32), {
            flag: 'wx',
            mode: 0o600,
          });
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
        }
      }
      const key = await readFile(this.keyFile);
      if (key.length !== 32) throw new Error('Invalid key file');
      await chmod(this.keyFile, 0o600);
      this.key = key;
      return key;
    } catch {
      throw new ServiceUnavailableException(
        'Не удалось открыть ключ шифрования настроек магазина',
      );
    }
  }

  private async seal(id: string, token: string): Promise<SealedToken> {
    const iv = randomBytes(12);
    const cipher = createCipheriv(
      'aes-256-gcm',
      await this.encryptionKey(true),
      iv,
    );
    cipher.setAAD(Buffer.from(`paypulse:mcp:v1:${id}`));
    const ciphertext = Buffer.concat([
      cipher.update(token, 'utf8'),
      cipher.final(),
    ]);
    return {
      algorithm: 'aes-256-gcm',
      iv: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };
  }

  private async unseal(id: string, sealed: SealedToken): Promise<string> {
    try {
      const iv = Buffer.from(sealed.iv, 'base64');
      const tag = Buffer.from(sealed.tag, 'base64');
      if (iv.length !== 12 || tag.length !== 16)
        throw new Error('Invalid envelope');
      const decipher = createDecipheriv(
        'aes-256-gcm',
        await this.encryptionKey(false),
        iv,
      );
      decipher.setAAD(Buffer.from(`paypulse:mcp:v1:${id}`));
      decipher.setAuthTag(tag);
      const token = Buffer.concat([
        decipher.update(Buffer.from(sealed.ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      const validated = safeToken(token);
      if (!validated || validated !== token)
        throw new Error('Invalid decrypted token');
      return validated;
    } catch {
      throw new ServiceUnavailableException(
        'Не удалось расшифровать настройки магазина. Существующие данные не изменены.',
      );
    }
  }

  private async load(): Promise<PrivateState> {
    if (this.state) return this.state;
    try {
      const state = settingsSchema.parse(
        JSON.parse(await readFile(this.file, 'utf8')),
      );
      for (const [id, settings] of Object.entries(state.profiles)) {
        if (settings.encryptedToken)
          await this.unseal(id, settings.encryptedToken);
      }
      this.state = state;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        this.state = { version: 1, profiles: {} };
      else
        throw new ServiceUnavailableException(
          'Не удалось прочитать защищённые настройки магазина. Существующие данные не изменены.',
        );
    }
    return this.state;
  }

  private async persist(state: PrivateState): Promise<void> {
    const temporary = `${this.file}.${randomUUID()}.tmp`;
    try {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      await writeFile(temporary, JSON.stringify(state, null, 2), {
        mode: 0o600,
      });
      await rename(temporary, this.file);
    } catch {
      await rm(temporary, { force: true }).catch(() => undefined);
      throw new ServiceUnavailableException(
        'Не удалось сохранить настройки магазина. Данные не изменены.',
      );
    }
  }

  private environmentToken(profile: Profile): string | null {
    return (
      process.env[profile.payment.mcpTokenEnv]?.trim() ||
      process.env.YOOKASSA_MCP_TOKEN?.trim() ||
      null
    );
  }

  private publicSettings(
    state: PrivateState,
    profile: Profile,
  ): MerchantSettings {
    const saved = state.profiles[profile.id];
    const source = saved?.encryptedToken
      ? 'profile'
      : this.environmentToken(profile)
        ? 'environment'
        : 'none';
    return {
      profileId: profile.id,
      name:
        saved?.name ??
        (profile.id === 'dvizh'
          ? 'DVIZH STORE'
          : profile.id === 'studio'
            ? 'Практика'
            : profile.brand.name),
      kind:
        saved?.kind ??
        (profile.id === 'studio' ? 'Онлайн-школа' : 'Интернет-магазин'),
      mcp: {
        configured: source !== 'none',
        source,
        gatewayId:
          saved?.gatewayId !== undefined
            ? saved.gatewayId
            : profile.payment.gatewayId,
        updatedAt: saved?.mcpUpdatedAt ?? null,
      },
    };
  }

  async get(value?: unknown): Promise<MerchantSettings> {
    const profile = this.profile(value);
    return this.locked(async () =>
      this.publicSettings(await this.load(), profile),
    );
  }

  async list(): Promise<MerchantSettings[]> {
    return this.locked(async () => {
      const state = await this.load();
      return this.profiles
        .list()
        .map((profile) => this.publicSettings(state, profile));
    });
  }

  async update(value: unknown): Promise<MerchantSettings> {
    const input = this.parse(value, true);
    return this.locked(async () => {
      const state = structuredClone(await this.load());
      const id = input.profile.id;
      const saved = state.profiles[id] ?? {
        name: input.name!,
        kind: input.kind!,
        mcpUpdatedAt: null,
      };
      saved.name = input.name!;
      saved.kind = input.kind!;
      if (input.token !== undefined)
        saved.encryptedToken = await this.seal(id, input.token);
      if (input.gatewayId !== undefined) saved.gatewayId = input.gatewayId;
      if (input.token !== undefined || input.gatewayId !== undefined)
        saved.mcpUpdatedAt = this.now().toISOString();
      state.profiles[id] = saved;
      await this.persist(state);
      this.state = state;
      return this.publicSettings(state, input.profile);
    });
  }

  // Internal credential resolution; controllers return only the checker result.
  async credentialsForCheck(
    value: unknown,
  ): Promise<{ token: string | null; gatewayId: string | null }> {
    const input = this.parse(value, false);
    return this.locked(async () => {
      const state = await this.load();
      const saved = state.profiles[input.profile.id];
      return {
        token:
          input.token ??
          (saved?.encryptedToken
            ? await this.unseal(input.profile.id, saved.encryptedToken)
            : this.environmentToken(input.profile)),
        gatewayId:
          input.gatewayId !== undefined
            ? input.gatewayId
            : saved?.gatewayId !== undefined
              ? saved.gatewayId
              : input.profile.payment.gatewayId,
      };
    });
  }
}
