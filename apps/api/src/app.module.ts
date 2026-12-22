import { Controller, HttpCode, Module, Post } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { AuthModule, Roles } from './auth/auth';
import { CatalogModule } from './catalog/catalog';
import { AllExceptionsFilter, AppError } from './common/errors';
import { InvoicesController, QuotesController } from './controllers';
import { InvoicesService } from './invoices/invoices.service';
import { PrismaModule, PrismaService } from './prisma.service';
import { QuotesService } from './quotes/quotes.service';
import { seedDemo } from './seed/seed';

/** Demo-only: resets the database to the seed state. Disabled unless DEMO_MODE=true. */
@Controller('admin')
export class AdminController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('reset')
  @HttpCode(200)
  @Roles('ADMIN')
  async reset() {
    if (process.env.DEMO_MODE !== 'true') throw new AppError(404, 'NOT_FOUND', 'Not found');
    return seedDemo(this.prisma);
  }
}

@Module({
  imports: [PrismaModule, AuthModule, CatalogModule],
  controllers: [QuotesController, InvoicesController, AdminController],
  providers: [QuotesService, InvoicesService, { provide: APP_FILTER, useClass: AllExceptionsFilter }],
})
export class AppModule {}
