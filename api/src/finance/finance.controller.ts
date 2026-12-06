import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { YooKassaMcpService } from '../yookassa/yookassa-mcp.service';
import { FinanceChatService } from './finance-chat.service';
import { FinanceService } from './finance.service';
import { profileId } from './finance.validation';
import { MerchantSettingsService } from './merchant-settings.service';
import type {
  MerchantConnectionResult,
  MerchantSettingsResponse,
  FinanceChatStreamEvent,
} from './finance.types';

@Controller('finance')
export class FinanceController {
  constructor(
    private readonly finance: FinanceService,
    private readonly chat: FinanceChatService,
    private readonly merchantSettings: MerchantSettingsService,
    private readonly mcp: YooKassaMcpService,
  ) {}

  @Get()
  snapshot(@Query('profileId') id?: unknown) {
    return this.finance.snapshot(id);
  }

  @Post('action')
  @HttpCode(HttpStatus.OK)
  action(@Body() input: unknown) {
    return this.finance.act(input);
  }

  @Post('chat')
  @HttpCode(HttpStatus.OK)
  reply(@Body() input: unknown) {
    return this.chat.reply(input);
  }

  @Post('chat/stream')
  @HttpCode(HttpStatus.OK)
  async streamReply(
    @Body() input: unknown,
    @Res() response: Response,
  ): Promise<void> {
    const abort = new AbortController();
    const disconnected = () => abort.abort();
    response.on('close', disconnected);
    const write = (event: FinanceChatStreamEvent) => {
      if (abort.signal.aborted || response.destroyed || response.writableEnded)
        return;
      if (!response.headersSent) {
        response.status(HttpStatus.OK).set({
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-store, no-transform',
          'X-Accel-Buffering': 'no',
        });
        response.flushHeaders();
      }
      response.write(`${JSON.stringify(event)}\n`);
    };
    try {
      const result = await this.chat.reply(input, write, abort.signal);
      write({ type: 'result', data: result });
    } catch (error) {
      if (abort.signal.aborted) return;
      if (!response.headersSent) throw error;
      write({
        type: 'error',
        message:
          error instanceof HttpException
            ? error.message
            : 'Не удалось получить ответ от ассистента. Повторите запрос.',
      });
    } finally {
      response.off('close', disconnected);
      if (
        response.headersSent &&
        !response.destroyed &&
        !response.writableEnded
      )
        response.end();
    }
  }

  @Get('settings')
  getSettings(@Query('profileId') id?: unknown) {
    return this.merchantSettings.get(id);
  }

  @Post('settings')
  @HttpCode(HttpStatus.OK)
  async updateSettings(
    @Body() input: unknown,
  ): Promise<MerchantSettingsResponse> {
    const settings = await this.merchantSettings.update(input);
    return {
      settings,
      snapshot: await this.finance.snapshot(settings.profileId),
    };
  }

  @Get('connection')
  async connection(
    @Query('profileId') id?: unknown,
  ): Promise<MerchantConnectionResult> {
    return this.checkConnection({ profileId: profileId(id) });
  }

  @Post('connection')
  @HttpCode(HttpStatus.OK)
  async checkConnection(
    @Body() input: unknown,
  ): Promise<MerchantConnectionResult> {
    const credentials = await this.merchantSettings.credentialsForCheck(input);
    if (!credentials.token)
      return { connected: false, tools: [], message: 'MCP-токен не задан' };
    return this.mcp.inspectConnection({
      token: credentials.token,
      gatewayId: credentials.gatewayId,
    });
  }
}
