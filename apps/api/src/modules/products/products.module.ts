import { JwtModule } from '@nestjs/jwt';
import { env } from '../../config/env.js';
import { Module } from '@nestjs/common';
import { ProductsController } from './products.controller.js';
import { ProductsService } from './products.service.js';
import { AuthGuard } from '../../common/auth.guard.js';
import { RolesGuard } from '../../common/roles.guard.js';
@Module({ imports: [JwtModule.register({ secret: env.jwtAccessSecret })], controllers: [ProductsController], providers: [ProductsService, AuthGuard, RolesGuard] })
export class ProductsModule {}
