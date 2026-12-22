import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { customerInputSchema, DEFAULT_CURRENCY, parseMoney, productPriceSchema } from '@qi/shared';
import { z } from 'zod';
import { Roles } from '../auth/auth';
import { AppError } from '../common/errors';
import { customerDto, productDto } from '../common/serialize';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma.service';

@Controller('customers')
export class CustomersController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Query('search') search?: string) {
    const customers = await this.prisma.customer.findMany({
      where: search ? { name: { contains: search, mode: 'insensitive' } } : undefined,
      orderBy: { name: 'asc' },
    });
    return customers.map(customerDto);
  }

  @Post()
  @Roles('SALES')
  async create(@Body(new ZodPipe(customerInputSchema)) body: z.infer<typeof customerInputSchema>) {
    const c = await this.prisma.customer.create({
      data: { ...body, currency: body.currency ?? DEFAULT_CURRENCY },
    });
    return customerDto(c);
  }
}

@Controller('products')
export class ProductsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list() {
    return (await this.prisma.product.findMany({ orderBy: { sku: 'asc' } })).map(productDto);
  }

  /** Catalogue price change. Has no effect on accepted quotes or issued invoices (they hold snapshots). */
  @Patch(':id')
  @Roles('ADMIN')
  async updatePrice(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(productPriceSchema)) body: z.infer<typeof productPriceSchema>,
  ) {
    const exists = await this.prisma.product.findUnique({ where: { id } });
    if (!exists) throw AppError.notFound('Product');
    const p = await this.prisma.product.update({ where: { id }, data: { unitPriceCents: parseMoney(body.unitPrice) } });
    return productDto(p);
  }
}

@Module({ controllers: [CustomersController, ProductsController] })
export class CatalogModule {}
