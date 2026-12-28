import { JwtModule } from '@nestjs/jwt';
import { env } from '../../config/env.js';
import { Module } from '@nestjs/common';
import { InventoryController } from './inventory.controller.js';
import { InventoryService } from './inventory.service.js';
import { AuthGuard } from '../../common/auth.guard.js';
import { RolesGuard } from '../../common/roles.guard.js';
@Module({ imports: [JwtModule.register({ secret: env.jwtAccessSecret })], controllers: [InventoryController], providers: [InventoryService, AuthGuard, RolesGuard] })
export class InventoryModule {}
