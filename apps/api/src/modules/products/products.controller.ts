import { Body, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../../common/auth.guard.js';
import { RolesGuard } from '../../common/roles.guard.js';
import { Roles } from '../../common/roles.decorator.js';
import type { AuthenticatedRequest } from '../../common/auth.types.js';
import { CreateProductDto } from './products.dto.js';
import { ProductsService } from './products.service.js';
@ApiTags('Products') @ApiBearerAuth() @Controller('products') @UseGuards(AuthGuard, RolesGuard)
export class ProductsController {
  constructor(private readonly products: ProductsService) {}
  @Get() list(@Req() req: AuthenticatedRequest, @Query('search') search?: string) { return this.products.list(req.auth!, search ?? ''); }
  @Post() @Roles('OWNER','ADMIN','MANAGER') create(@Req() req: AuthenticatedRequest, @Body() body: CreateProductDto) { return this.products.create(req.auth!, body); }
}
