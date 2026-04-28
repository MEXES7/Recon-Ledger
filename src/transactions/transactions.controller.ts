import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  Query,
  UploadedFile,
  UseInterceptors,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiTags,
  ApiOperation,
  ApiConsumes,
  ApiBody,
  ApiQuery,
} from '@nestjs/swagger';

import { TransactionsService } from './transactions.service';
import {
  IngestTransactionDto,
  BulkIngestDto,
} from './dto/ingest-transaction.dto';
import { PaymentSource, TransactionStatus } from '../common/enums';

@ApiTags('Transactions')
@Controller('transactions')
export class TransactionsController {
  constructor(private readonly svc: TransactionsService) {}

  @Post('ingest')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Ingest a single transaction' })
  ingest(@Body() dto: IngestTransactionDto) {
    return this.svc.ingest(dto);
  }

  @Post('ingest/bulk')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Ingest multiple transactions at once' })
  bulkIngest(@Body() dto: BulkIngestDto) {
    return this.svc.bulkIngest(dto);
  }

  @Post('ingest/csv')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Ingest transactions from a CSV file (bank statement)',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
    },
  })
  @UseInterceptors(FileInterceptor('file'))
  ingestCsv(
    @UploadedFile() file: Express.Multer.File,
    @Query('source') source: PaymentSource = PaymentSource.BANK,
  ) {
    return this.svc.ingestCsv(file.buffer, source);
  }

  @Get()
  @ApiOperation({ summary: 'List transactions with optional filters' })
  @ApiQuery({ name: 'source', enum: PaymentSource, required: false })
  @ApiQuery({ name: 'status', enum: TransactionStatus, required: false })
  @ApiQuery({ name: 'from', required: false, type: String })
  @ApiQuery({ name: 'to', required: false, type: String })
  @ApiQuery({ name: 'limit', required: false, type: Number })
  @ApiQuery({ name: 'offset', required: false, type: Number })
  findAll(
    @Query('source') source?: PaymentSource,
    @Query('status') status?: TransactionStatus,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('limit') limit?: number,
    @Query('offset') offset?: number,
  ) {
    return this.svc.findAll({ source, status, from, to, limit, offset });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get a single transaction by ID' })
  findOne(@Param('id') id: string) {
    return this.svc.findOne(id);
  }
}
