import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { LedgerService } from './ledger.service';

@ApiTags('Ledger')
@Controller('ledger')
export class LedgerController {
  constructor(private readonly svc: LedgerService) {}

  @Get('trial-balance')
  @ApiOperation({ summary: 'Get trial balance across all accounts' })
  trialBalance() {
    return this.svc.getTrialBalance();
  }

  @Get('summary')
  @ApiOperation({ summary: 'Get ledger summary with debit/credit totals and balance check' })
  summary() {
    return this.svc.getLedgerSummary();
  }

  @Get('account/:code')
  @ApiOperation({ summary: 'Get all ledger entries for a specific account' })
  @ApiQuery({ name: 'from', required: false })
  @ApiQuery({ name: 'to', required: false })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'offset', required: false, type: Number })
  getAccount(
    @Param('code') code: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ) {
    return this.svc.getAccountLedger(code, from, to, limit, offset);
  }
}
