import { JwtModule } from '@nestjs/jwt';
import { env } from '../../config/env.js';
import { Module } from '@nestjs/common';
import { WarehousesController } from './warehouses.controller.js';
import { WarehousesService } from './warehouses.service.js';
import { AuthGuard } from '../../common/auth.guard.js';
import { RolesGuard } from '../../common/roles.guard.js';
@Module({ imports: [JwtModule.register({ secret: env.jwtAccessSecret })], controllers: [WarehousesController], providers: [WarehousesService, AuthGuard, RolesGuard] })
export class WarehousesModule {}
