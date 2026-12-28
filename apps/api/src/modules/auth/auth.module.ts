import { Module } from '@nestjs/common';
import { env } from '../../config/env.js';
import { JwtModule } from '@nestjs/jwt';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AuthGuard } from '../../common/auth.guard.js';
import { RolesGuard } from '../../common/roles.guard.js';

@Module({
  imports: [JwtModule.register({ secret: env.jwtAccessSecret, signOptions: { expiresIn: (process.env['JWT_ACCESS_TTL'] ?? '15m') as never } })],
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, RolesGuard],
  exports: [AuthGuard, RolesGuard]
})
export class AuthModule {}
