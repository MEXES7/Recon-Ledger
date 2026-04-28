# Payment Reconciliation System

A production-grade NestJS backend that ingests transactions from multiple payment sources, reconciles inconsistencies, and maintains a double-entry ledger with full audit trails.

---

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Configuration](#configuration)
- [Database Setup](#database-setup)
- [Running the App](#running-the-app)
- [API Overview](#api-overview)
- [Ingestion](#ingestion)
- [Reconciliation](#reconciliation)
- [Project Structure](#project-structure)
- [Environment Variables](#environment-variables)

---

## Overview

This system ingests transactions from multiple payment sources (Paystack, Stripe, Flutterwave, bank statements), normalizes them into a unified schema, and runs a reconciliation engine that detects and resolves discrepancies. Every financial action is recorded as an immutable double-entry journal entry with a complete audit trail.

```
Single transaction  ──┐
Bulk transactions   ──┼──▶  Ingestion  ──▶  Normalization  ──▶  Reconciliation  ──▶  Ledger + Audit
CSV (bank statement)──┘
```

---

## Features

- **Unified ingestion** — single, bulk, and CSV ingestion through one service regardless of payment source
- **Idempotent processing** — duplicate transactions (same `source` + `sourceTxId`) are detected and marked `DUPLICATE` rather than re-inserted
- **CSV bank statement support** — flexible column mapping handles varied bank export formats
- **Reconciliation engine** — detects missing, phantom, amount-mismatch, and status-conflict transactions
- **Auto-resolution rules** — small fee differences are resolved automatically; others are flagged for manual review
- **Double-entry ledger** — every transaction posts balanced debit/credit journal entries; corrections use reversals, never overwrites
- **Audit trail** — every state change (create, update, status change) is logged with actor, timestamp, and before/after snapshot
- **Swagger UI** — auto-generated API docs available at `/api/docs`

---

## Tech Stack

| Layer       | Technology                          |
| ----------- | ----------------------------------- |
| Framework   | NestJS 10                           |
| Language    | TypeScript 5                        |
| ORM         | TypeORM 0.3                         |
| Database    | PostgreSQL 15                       |
| Scheduler   | @nestjs/schedule                    |
| CSV Parsing | csv-parse                           |
| Validation  | class-validator + class-transformer |
| HTTP Client | Axios                               |
| Docs        | @nestjs/swagger                     |

---

## Prerequisites

- **Node.js** v18 or higher
- **npm** v9 or higher
- **PostgreSQL** v14 or higher

---

## Installation

**1. Clone the repository**

```bash
git clone https://github.com/your-org/payment-reconciliation.git
cd payment-reconciliation
```

**2. Install dependencies**

```bash
npm install
```

**3. Copy environment file**

```bash
cp .env.example .env
```

Then fill in your values — see [Environment Variables](#environment-variables) below.

---

## Configuration

All configuration is driven by environment variables loaded via `@nestjs/config`. The `.env.example` file at the project root lists every required variable.

Key sections to configure before starting:

- **Database** — PostgreSQL connection details
- **Provider keys** — API keys for each payment provider used during reconciliation
- **Reconciliation** — cron schedule, time window, and fee tolerance threshold

---

## Database Setup

**1. Create the database**

```sql
CREATE DATABASE payment_reconciliation;
```

**2. Run migrations**

```bash
npm run migration:run
```

**3. Generate a new migration after entity changes**

```bash
npm run migration:generate -- src/database/migrations/MigrationName
```

**4. Revert the last migration**

```bash
npm run migration:revert
```

> ⚠️ Never set `DB_SYNCHRONIZE=true` in production. Always use migrations.

---

## Running the App

**Development**

```bash
npm run start:dev
```

**Production**

```bash
npm run build
npm run start:prod
```

**Debug**

```bash
npm run start:debug
```

The server starts on the port defined by `PORT` in your `.env` (default: `3000`).

Swagger UI is available at `http://localhost:3000/api/docs`.

---

## API Overview

All routes are prefixed with `/api/v1`. Full interactive docs are at `/api/docs`.

| Method  | Route                          | Description                             |
| ------- | ------------------------------ | --------------------------------------- |
| `POST`  | `/transactions/ingest`         | Ingest a single transaction             |
| `POST`  | `/transactions/ingest/bulk`    | Ingest multiple transactions at once    |
| `POST`  | `/transactions/ingest/csv`     | Upload a CSV bank statement             |
| `GET`   | `/transactions`                | List transactions with optional filters |
| `GET`   | `/transactions/:id`            | Get a single transaction                |
| `POST`  | `/reconciliation/run`          | Manually trigger a reconciliation run   |
| `GET`   | `/reconciliation/runs`         | List all reconciliation runs            |
| `GET`   | `/reconciliation/runs/:id`     | Get a run with its discrepancies        |
| `GET`   | `/discrepancies`               | List open discrepancies                 |
| `PATCH` | `/discrepancies/:id/resolve`   | Manually resolve a discrepancy          |
| `GET`   | `/ledger/entries`              | List journal entries                    |
| `GET`   | `/ledger/balance/:accountCode` | Get current balance for an account      |
| `GET`   | `/audit`                       | Query audit log by entity type and ID   |

---

## Ingestion

All ingestion flows go through `TransactionsService` and share the same idempotency and audit logic.

### Single Transaction

`POST /transactions/ingest`

Accepts one transaction. If the same `source` + `sourceTxId` combination already exists, the record is returned as-is. If the existing record is still `PENDING`, it is marked `DUPLICATE` and an audit entry is written.

```json
{
  "source": "PAYSTACK",
  "sourceTxId": "ps_txn_abc123",
  "amount": "5000.000000",
  "currency": "NGN",
  "txType": "CREDIT",
  "description": "Payment for order #99",
  "reference": "order-99",
  "txDate": "2025-04-01T10:00:00Z"
}
```

### Bulk Ingest

`POST /transactions/ingest/bulk`

Accepts an array of transactions under a `transactions` key. Each item is processed individually through the same single-ingest logic, so idempotency is enforced per item. The response reports how many were ingested, how many were duplicates, and any per-item errors.

```json
{
  "transactions": [ ...array of IngestTransactionDto... ]
}
```

Response:

```json
{
  "ingested": 48,
  "duplicates": 2,
  "errors": []
}
```

### CSV Upload (Bank Statements)

`POST /transactions/ingest/csv`

Accepts a `multipart/form-data` CSV file. The parser handles varied column naming conventions across bank export formats — it looks for common aliases for each field (`amount`/`Amount`/`AMOUNT`, `date`/`Date`/`transaction_date`, etc.).

**Supported columns:**

| Field          | Accepted column names                |
| -------------- | ------------------------------------ |
| Amount         | `amount`, `Amount`, `AMOUNT`         |
| Currency       | `currency`, `Currency`               |
| Transaction ID | `id`, `transaction_id`, `ref`        |
| Date           | `date`, `Date`, `transaction_date`   |
| Description    | `description`, `Description`, `memo` |
| Reference      | `reference`, `Reference`, `order_id` |

Rows with a negative amount are classified as `DEBIT`; positive as `CREDIT`. The `source` defaults to `BANK` but can be overridden per request.

---

**How it works:**

1. Loads all transactions with status `PENDING` from the database
2. Fetches the corresponding records from each provider for the same time window
3. Matches internal records to provider records by `source` + `sourceTxId`
4. For each match, compares `amount`, `status`, and `currency`
5. Flags unmatched or mismatched records as discrepancies
6. Runs auto-resolution rules (amount differences within `RECONCILIATION_FEE_TOLERANCE` are resolved automatically)
7. Remaining discrepancies are left as `OPEN` for manual review

---

## Project Structure

```
src/
├── app.module.ts
├── main.ts
├── config/
│   ├── database.config.ts
│   └── app.config.ts
├── common/
│   ├── enums/                     # PaymentSource, TransactionStatus, TransactionType, AuditAction, etc.
│
├── transactions/
│   ├── transactions.module.ts
│   ├── transactions.controller.ts # POST ingest, bulk, csv · GET list, findOne
│   ├── transactions.service.ts    # ingest · bulkIngest · ingestCsv · findAll · findOne · findPendingForReconciliation
│   ├── entities/
│   │   └── raw-transaction.entity.ts
│   └── dto/
│       └── ingest-transaction.dto.ts  # IngestTransactionDto · BulkIngestDto
├── reconciliation/
│   ├── reconciliation.module.ts
│   ├── reconciliation.controller.ts
│   ├── reconciliation.service.ts  # Orchestrates runs, exports RunResult
│   ├── entities/
│      └── reconciliation-record.entity.ts
├── ledger/
│   ├── ledger.module.ts
│   ├── ledger.controller.ts
│   ├── ledger.service.ts
│   ├── entities/
│      └── ledger-entry.entity.ts
├── audit/
│   ├── audit.module.ts
│   ├── audit.controller.ts
│   └── audit.service.ts
│   ├── entities/
│   │   └── audit-log.entity.ts
├── webhook/
│   ├── raw-body.middleware.ts
│   ├── webhook-provider.decorator.ts
│   ├── webhook.controller.ts
│   └── webhook.guard.ts
│   ├── webhook.module.ts
│   └── webhook.normalizer.ts
└── database/
    └── migrations/
```

---

## Environment Variables

| Variable                           | Required | Default                   | Description                               |
| ---------------------------------- | -------- | ------------------------- | ----------------------------------------- |
| `NODE_ENV`                         | No       | `development`             | App environment                           |
| `PORT`                             | No       | `3000`                    | HTTP port                                 |
| `DB_HOST`                          | Yes      | —                         | PostgreSQL host                           |
| `DB_PORT`                          | No       | `5432`                    | PostgreSQL port                           |
| `DB_USERNAME`                      | Yes      | —                         | PostgreSQL user                           |
| `DB_PASSWORD`                      | Yes      | —                         | PostgreSQL password                       |
| `DB_DATABASE`                      | Yes      | —                         | Database name                             |
| `DB_SYNCHRONIZE`                   | No       | `false`                   | Auto-sync schema (dev only)               |
| `DB_LOGGING`                       | No       | `false`                   | Log SQL queries                           |
| `PAYSTACK_SECRET_KEY`              | Yes      | —                         | Paystack secret key                       |
| `PAYSTACK_BASE_URL`                | No       | `https://api.paystack.co` | Paystack API base URL                     |
| `STRIPE_WEBHOOK_SECRET`            | Yes      | —                         | Stripe webhook signing secret             |
| `FLUTTERWAVE_WEBHOOK_SECRET`       | Yes      | —                         | Flutterwave secret key                    |
| `RECONCILIATION_MATCH_WINDOW_DAYS` | No       | `3`                       | days of data fetched per run              |
| `RECONCILIATION_FEE_TOLERANCE`     | No       | `0.1`                     | Max kobo/cent difference for auto-resolve |
