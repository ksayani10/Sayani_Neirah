import {
  Body,
  CanActivate,
  Controller,
  createParamDecorator,
  ExecutionContext,
  Get,
  HttpCode,
  Injectable,
  Module,
  Post,
  SetMetadata,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { loginSchema, Role } from '@qi/shared';
import * as bcrypt from 'bcryptjs';
import type { Request } from 'express';
import { z } from 'zod';
import { AppError } from '../common/errors';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma.service';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
}

const IS_PUBLIC = 'isPublic';
const ROLES = 'roles';
const AUDIT_QUOTE_ACTION = 'auditQuoteAction';

export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Restricts a route to the given roles. ADMIN is NOT implicitly included. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);
/** Marks a /quotes/:id/<action> route so that denied attempts are written to the quote history. */
export const AuditQuoteAction = (action: string) => SetMetadata(AUDIT_QUOTE_ACTION, action);

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  return ctx.switchToHttp().getRequest<Request & { user: AuthUser }>().user;
});

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in required');
    let payload: { sub: string };
    try {
      payload = await this.jwt.verifyAsync(token);
    } catch {
      throw new AppError(401, 'UNAUTHENTICATED', 'Session expired or invalid; sign in again');
    }
    // Role is read from the database on every request so a role change takes effect immediately.
    const user = await this.prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'User no longer exists');
    req.user = { id: user.id, email: user.email, name: user.name, role: user.role };

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, targets);
    if (roles && !roles.includes(user.role)) {
      const message = `Role ${user.role} is not permitted; requires ${roles.join(' or ')}.`;
      const action = this.reflector.get<string | undefined>(AUDIT_QUOTE_ACTION, ctx.getHandler());
      if (action) await this.auditDenied(String(req.params.id), action, req.user, message);
      throw new AppError(403, 'FORBIDDEN_ROLE', message);
    }
    return true;
  }

  private async auditDenied(quoteId: string, action: string, user: AuthUser, message: string) {
    if (!z.string().uuid().safeParse(quoteId).success) return;
    await this.prisma.quoteEvent
      .create({
        data: { quoteId, type: 'ACTION_REJECTED', action, actorId: user.id, actorName: user.name, message },
      })
      .catch(() => undefined); // quote may not exist; the 403 is still returned
  }
}

@Controller('auth')
export class AuthController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body(new ZodPipe(loginSchema)) body: z.infer<typeof loginSchema>) {
    const user = await this.prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
    const ok = user && (await bcrypt.compare(body.password, user.passwordHash));
    if (!user || !ok) throw new AppError(401, 'UNAUTHENTICATED', 'Invalid email or password');
    const token = await this.jwt.signAsync({ sub: user.id, role: user.role });
    return { token, user: { id: user.id, email: user.email, name: user.name, role: user.role } };
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return user;
  }
}

@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => {
        const secret = process.env.JWT_SECRET;
        if (!secret) throw new Error('JWT_SECRET must be set');
        return { secret, signOptions: { expiresIn: '8h' } };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }],
})
export class AuthModule {}
