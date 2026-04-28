import {
  IsEnum, IsNotEmpty, IsNumberString, IsOptional,
  IsString, Length, IsDateString,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentSource, TransactionType } from '../../common/enums';

export class IngestTransactionDto {
  @ApiProperty({ enum: PaymentSource })
  @IsEnum(PaymentSource)
  source: PaymentSource;

  @ApiProperty({ description: 'ID assigned by the payment provider' })
  @IsString()
  @IsNotEmpty()
  sourceTxId: string;

  @ApiProperty({ example: '100.50' })
  @IsNumberString()
  amount: string;

  @ApiPropertyOptional({ example: 'USD', default: 'USD' })
  @IsOptional()
  @IsString()
  @Length(3, 3)
  currency?: string;

  @ApiProperty({ enum: TransactionType })
  @IsEnum(TransactionType)
  txType: TransactionType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ description: 'Invoice / order reference used for matching' })
  @IsOptional()
  @IsString()
  reference?: string;

  @ApiProperty({ description: 'ISO-8601 transaction date', example: '2024-01-15T10:30:00Z' })
  @IsDateString()
  txDate: string;

  @ApiPropertyOptional({ description: 'Raw payload from provider (stored as-is)' })
  @IsOptional()
  rawPayload?: Record<string, any>;
}

export class BulkIngestDto {
  @ApiProperty({ type: [IngestTransactionDto] })
  transactions: IngestTransactionDto[];
}
