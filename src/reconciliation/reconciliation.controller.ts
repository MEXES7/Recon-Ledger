import {
  Controller,
  Post,
  Get,
  Patch,
  Param,
  Body,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiQuery } from '@nestjs/swagger';
import { IsString, IsNotEmpty } from 'class-validator';
import { ReconciliationService, RunResult } from './reconciliation.service';
import { ReconciliationResult } from '../common/enums';

class ManualReconcileDto {
  @IsString()
  @IsNotEmpty()
  notes: string;

  @IsString()
  @IsNotEmpty()
  performedBy: string;
}

@ApiTags('Reconciliation')
@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly svc: ReconciliationService) {}

  @Post('run')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Trigger a reconciliation run over all PENDING transactions',
  })
  run(): Promise<RunResult> {
    return this.svc.run();
  }

  @Get()
  @ApiOperation({ summary: 'List reconciliation records' })
  @ApiQuery({ name: 'result', enum: ReconciliationResult, required: false })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'offset', required: false, type: Number })
  findAll(
    @Query('result') result?: ReconciliationResult,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ) {
    return this.svc.findAll({ result, limit, offset });
  }

  @Patch(':id/manual')
  @ApiOperation({ summary: 'Manually reconcile a disputed / unmatched record' })
  manualReconcile(@Param('id') id: string, @Body() dto: ManualReconcileDto) {
    return this.svc.manualReconcile(id, dto.notes, dto.performedBy);
  }
}
