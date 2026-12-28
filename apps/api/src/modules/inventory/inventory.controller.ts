import { Body, Controller, Get, Headers, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import { AuthGuard } from '../../common/auth.guard.js';
import { RolesGuard } from '../../common/roles.guard.js';
import { Roles } from '../../common/roles.decorator.js';
import type { AuthenticatedRequest } from '../../common/auth.types.js';
import { AdjustmentDto, CreateReservationDto, CreateTransferDto } from './inventory.dto.js';
import { InventoryService } from './inventory.service.js';

@ApiTags('Inventory')
@ApiBearerAuth()
@Controller('inventory')
@UseGuards(AuthGuard, RolesGuard)
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('balances')
  balances(@Req() req: AuthenticatedRequest, @Query('warehouseId', new ParseUUIDPipe({ optional: true })) warehouseId?: string) {
    return this.inventory.balances(req.auth!, warehouseId);
  }

  @Get('products/:productId/warehouses/:warehouseId/movements')
  movements(
    @Req() req: AuthenticatedRequest,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Param('warehouseId', ParseUUIDPipe) warehouseId: string
  ) {
    return this.inventory.movements(req.auth!, productId, warehouseId);
  }

  @Post('adjustments')
  @Roles('OWNER', 'ADMIN', 'MANAGER', 'OPERATOR')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  adjust(
    @Req() req: AuthenticatedRequest,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: AdjustmentDto
  ) {
    return this.inventory.adjust(req.auth!, key, body);
  }

  @Post('reservations')
  @Roles('OWNER', 'ADMIN', 'MANAGER', 'OPERATOR')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  reserve(
    @Req() req: AuthenticatedRequest,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: CreateReservationDto
  ) {
    return this.inventory.reserve(req.auth!, key, body);
  }

  @Post('reservations/:id/release')
  @Roles('OWNER', 'ADMIN', 'MANAGER', 'OPERATOR')
  release(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventory.reservationAction(req.auth!, id, 'RELEASE');
  }

  @Post('reservations/:id/consume')
  @Roles('OWNER', 'ADMIN', 'MANAGER', 'OPERATOR')
  consume(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventory.reservationAction(req.auth!, id, 'CONSUME');
  }

  @Get('reservations')
  listReservations(@Req() req: AuthenticatedRequest) {
    return this.inventory.listReservations(req.auth!);
  }

  @Get('transfers')
  listTransfers(@Req() req: AuthenticatedRequest) {
    return this.inventory.listTransfers(req.auth!);
  }

  @Post('transfers')
  @Roles('OWNER', 'ADMIN', 'MANAGER', 'OPERATOR')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  transfer(
    @Req() req: AuthenticatedRequest,
    @Headers('idempotency-key') key: string | undefined,
    @Body() body: CreateTransferDto
  ) {
    return this.inventory.createTransfer(req.auth!, key, body);
  }

  @Post('transfers/:id/receive')
  @Roles('OWNER', 'ADMIN', 'MANAGER', 'OPERATOR')
  receiveTransfer(@Req() req: AuthenticatedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.inventory.receiveTransfer(req.auth!, id);
  }
}
