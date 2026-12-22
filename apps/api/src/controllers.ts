import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  paymentInputSchema,
  PaymentInput,
  QuoteInput,
  quoteInputSchema,
  QuoteUpdateInput,
  quoteUpdateSchema,
  rejectQuoteSchema,
} from '@qi/shared';
import { z } from 'zod';
import { AuditQuoteAction, AuthUser, CurrentUser, Roles } from './auth/auth';
import { ZodPipe } from './common/zod.pipe';
import { InvoicesService } from './invoices/invoices.service';
import { QuotesService } from './quotes/quotes.service';

const reviseSchema = z.object({ reason: z.string().max(500).optional() }).default({});

@Controller('quotes')
export class QuotesController {
  constructor(
    private readonly quotes: QuotesService,
    private readonly invoices: InvoicesService,
  ) {}

  @Get()
  list(@Query('search') search?: string, @Query('status') status?: string) {
    return this.quotes.list(search, status);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.quotes.get(id);
  }

  @Post()
  @Roles('SALES')
  create(@Body(new ZodPipe(quoteInputSchema)) body: QuoteInput, @CurrentUser() user: AuthUser) {
    return this.quotes.create(body, user);
  }

  @Patch(':id')
  @Roles('SALES')
  @AuditQuoteAction('edit')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(quoteUpdateSchema)) body: QuoteUpdateInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quotes.update(id, body, user);
  }

  @Post(':id/send')
  @HttpCode(200)
  @Roles('SALES')
  @AuditQuoteAction('send')
  send(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.quotes.send(id, user);
  }

  @Post(':id/revise')
  @HttpCode(200)
  @Roles('SALES')
  @AuditQuoteAction('revise')
  revise(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(reviseSchema)) body: z.infer<typeof reviseSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quotes.revise(id, user, body.reason);
  }

  @Post(':id/accept')
  @HttpCode(200)
  @Roles('APPROVER')
  @AuditQuoteAction('accept')
  accept(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.quotes.accept(id, user);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @Roles('APPROVER')
  @AuditQuoteAction('reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(rejectQuoteSchema)) body: z.infer<typeof rejectQuoteSchema>,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quotes.reject(id, body.reason, user);
  }

  @Post(':id/invoice')
  @Roles('FINANCE')
  @AuditQuoteAction('invoice')
  convert(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.invoices.convertQuote(id, user);
  }
}

@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

  @Get()
  list(@Query('search') search?: string, @Query('status') status?: string) {
    return this.invoices.list(search, status);
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.invoices.get(id);
  }

  @Post(':id/payments')
  @Roles('FINANCE')
  recordPayment(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(paymentInputSchema)) body: PaymentInput,
    @CurrentUser() user: AuthUser,
  ) {
    return this.invoices.recordPayment(id, body, user);
  }
}
