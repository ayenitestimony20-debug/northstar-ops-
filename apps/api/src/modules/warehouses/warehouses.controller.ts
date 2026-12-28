import { Body, Controller, Get, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../../common/auth.guard.js';
import { RolesGuard } from '../../common/roles.guard.js';
import { Roles } from '../../common/roles.decorator.js';
import type { AuthenticatedRequest } from '../../common/auth.types.js';
import { CreateWarehouseDto } from './warehouses.dto.js';
import { WarehousesService } from './warehouses.service.js';
@ApiTags('Warehouses') @ApiBearerAuth() @Controller('warehouses') @UseGuards(AuthGuard, RolesGuard)
export class WarehousesController {
  constructor(private readonly warehouses: WarehousesService) {}
  @Get() list(@Req() req: AuthenticatedRequest) { return this.warehouses.list(req.auth!); }
  @Post() @Roles('OWNER','ADMIN','MANAGER') create(@Req() req: AuthenticatedRequest, @Body() body: CreateWarehouseDto) { return this.warehouses.create(req.auth!, body); }
}
