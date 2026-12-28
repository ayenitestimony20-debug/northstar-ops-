import './config/env.js';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './database/prisma.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { InventoryModule } from './modules/inventory/inventory.module.js';
import { ProductsModule } from './modules/products/products.module.js';
import { WarehousesModule } from './modules/warehouses/warehouses.module.js';
import { HealthController } from './modules/health.controller.js';

const accessSecret = process.env['JWT_ACCESS_SECRET'];
if (!accessSecret || accessSecret.length < 48 || /replace|change-me|development-only/i.test(accessSecret)) {
  throw new Error('JWT_ACCESS_SECRET must be set to a unique random value of at least 48 characters.');
}

@Module({
  imports: [PrismaModule, ThrottlerModule.forRoot([{ ttl: 60_000, limit: 30 }]), AuthModule, InventoryModule, ProductsModule, WarehousesModule],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }]
})
export class AppModule {}
