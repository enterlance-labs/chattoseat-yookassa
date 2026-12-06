import { BadRequestException, Logger } from '@nestjs/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FinanceChatService } from '../finance/finance-chat.service';
import { FinanceController } from '../finance/finance.controller';
import { FinanceService } from '../finance/finance.service';
import { MerchantSettingsService } from '../finance/merchant-settings.service';
import { ProfilesService } from '../profiles/profiles.service';
import { YooKassaMcpService } from './yookassa-mcp.service';

jest.mock('@modelcontextprotocol/sdk/client/index.js', () => ({
  Client: jest.fn(),
}));
jest.mock('@modelcontextprotocol/sdk/client/streamableHttp.js', () => ({
  StreamableHTTPClientTransport: jest.fn(),
}));

describe('isolated MCP merchant connection checks', () => {
  const originalEnv = { ...process.env };
  let directory: string;
  let client: {
    connect: jest.Mock;
    listTools: jest.Mock;
    close: jest.Mock;
    callTool: jest.Mock;
  };
  let mcp: YooKassaMcpService;

  beforeEach(async () => {
    delete process.env.MCP_SETTINGS_ENCRYPTION_KEY;
    delete process.env.YOOKASSA_MCP_TOKEN;
    delete process.env.YOOKASSA_MCP_TOKEN_DVIZH;
    process.env.YOOKASSA_MCP_URL = 'https://configured-mcp.example.test';
    directory = await mkdtemp(join(tmpdir(), 'paypulse-check-'));
    client = {
      connect: jest.fn().mockResolvedValue(undefined),
      listTools: jest.fn().mockResolvedValue({
        tools: [
          { name: 'get_payments', inputSchema: { type: 'object' } },
          { name: 'get_refunds', inputSchema: { type: 'object' } },
        ],
      }),
      close: jest.fn().mockResolvedValue(undefined),
      callTool: jest.fn(),
    };
    jest.mocked(Client).mockImplementation(() => client as unknown as Client);
    jest.mocked(StreamableHTTPClientTransport).mockClear();
    mcp = new YooKassaMcpService();
  });
  afterEach(async () => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    process.env = { ...originalEnv };
    await rm(directory, { recursive: true, force: true });
  });

  it('sends only the chosen credentials to the fixed server and closes its read-only ephemeral client', async () => {
    const result = await mcp.inspectConnection({
      token: 'unsaved-inspection-token',
      gatewayId: 'gateway-custom',
    });
    expect(result).toMatchObject({
      connected: true,
      tools: ['get_payments', 'get_refunds'],
    });
    const [url, options] = jest.mocked(StreamableHTTPClientTransport).mock
      .calls[0];
    expect(url.toString()).toBe('https://configured-mcp.example.test/');
    expect(options?.requestInit?.headers).toEqual({
      Authorization: 'Bearer unsaved-inspection-token',
      'Mcp-Param-Gateway-Id': 'gateway-custom',
    });
    expect(client.connect.mock.calls[0][1].timeout).toBeLessThanOrEqual(15_000);
    expect(client.listTools.mock.calls[0][1].signal).toBeInstanceOf(
      AbortSignal,
    );
    expect(client.close).toHaveBeenCalledTimes(1);
    expect(client.callTool).not.toHaveBeenCalled();
  });

  it('returns a generic failure without logging or echoing credential-bearing upstream errors', async () => {
    const token = 'secret-rejected-token';
    client.connect.mockRejectedValue(new Error(`Upstream echoed ${token}`));
    const warning = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const result = await mcp.inspectConnection({ token, gatewayId: null });
    expect(result).toMatchObject({ connected: false, tools: [] });
    expect(result.message).toContain('Не удалось');
    expect(JSON.stringify(result)).not.toContain(token);
    expect(warning).not.toHaveBeenCalled();
    expect(client.close).toHaveBeenCalledTimes(1);
  });

  it.each(['connect', 'listTools'] as const)(
    'bounds a hanging %s operation and closes the temporary client',
    async (phase) => {
      jest.useFakeTimers();
      client[phase].mockImplementation(() => new Promise(() => undefined));
      const pending = mcp.inspectConnection({
        token: 'timeout-check-token',
        gatewayId: null,
      });
      await jest.advanceTimersByTimeAsync(12_000);
      expect(await pending).toMatchObject({ connected: false, tools: [] });
      expect(client.close).toHaveBeenCalledTimes(1);
    },
  );

  it('does not let a hanging close turn a failed check into an unbounded request', async () => {
    jest.useFakeTimers();
    client.connect.mockRejectedValue(new Error('Rejected'));
    client.close.mockImplementation(() => new Promise(() => undefined));
    const pending = mcp.inspectConnection({
      token: 'close-timeout-check-token',
      gatewayId: null,
    });
    await jest.advanceTimersByTimeAsync(500);
    expect(await pending).toMatchObject({ connected: false, tools: [] });
  });

  it('checks unsaved credentials without saving, then GET checks the saved credentials and failures preserve them', async () => {
    const profiles = new ProfilesService();
    const settings = new MerchantSettingsService(profiles, { directory });
    const finance = new FinanceService(profiles, { directory }, settings);
    const chat = new FinanceChatService(finance, {
      runAgentTurn: async () => {
        throw new Error('No chat expected');
      },
    });
    const controller = new FinanceController(finance, chat, settings, mcp);
    const savedToken = 'saved-profile-check-token';
    const saved = await controller.updateSettings({
      profileId: 'dvizh',
      name: 'Магазин',
      kind: 'Магазин',
      mcpToken: savedToken,
      gatewayId: 'saved-gateway',
    });
    expect(JSON.stringify(saved)).not.toContain(savedToken);
    expect(client.connect).not.toHaveBeenCalled();
    const file = join(directory, 'merchant-settings.v1.json');
    const before = await readFile(file, 'utf8');
    expect(
      await controller.checkConnection({
        profileId: 'dvizh',
        mcpToken: 'unsaved-profile-check-token',
        gatewayId: null,
      }),
    ).toMatchObject({ connected: true });
    expect(
      jest.mocked(StreamableHTTPClientTransport).mock.calls.at(-1)?.[1]
        ?.requestInit?.headers,
    ).toEqual({ Authorization: 'Bearer unsaved-profile-check-token' });
    expect(await readFile(file, 'utf8')).toBe(before);
    await controller.connection('dvizh');
    expect(
      jest.mocked(StreamableHTTPClientTransport).mock.calls.at(-1)?.[1]
        ?.requestInit?.headers,
    ).toEqual({
      Authorization: `Bearer ${savedToken}`,
      'Mcp-Param-Gateway-Id': 'saved-gateway',
    });
    await expect(
      controller.checkConnection({
        profileId: 'dvizh',
        url: 'https://untrusted.example',
        mcpToken: 'unsaved-profile-check-token',
      }),
    ).rejects.toThrow(BadRequestException);
    client.listTools.mockRejectedValue(
      new Error(`Token ${savedToken} rejected`),
    );
    const failed = await controller.checkConnection({
      profileId: 'dvizh',
      mcpToken: '',
    });
    expect(failed.connected).toBe(false);
    expect(JSON.stringify(failed)).not.toContain(savedToken);
    expect(await readFile(file, 'utf8')).toBe(before);
    expect(
      await settings.credentialsForCheck({ profileId: 'dvizh' }),
    ).toMatchObject({ token: savedToken });
  });
});
