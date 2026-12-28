import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsNumber, IsString, IsUUID, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
export class AdjustmentDto {
  @IsUUID() productId!: string;
  @IsUUID() warehouseId!: string;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(-999999999) @Max(999999999) delta!: number;
  @IsIn(['RECEIPT','ISSUE','ADJUSTMENT']) movementType!: 'RECEIPT'|'ISSUE'|'ADJUSTMENT';
  @IsString() @Length(3, 240) @Matches(/\S/) reason!: string;
}
export class ReservationLineDto {
  @IsUUID() productId!: string;
  @IsUUID() warehouseId!: string;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(0.0001) @Max(999999999) quantity!: number;
}
export class CreateReservationDto {
  @IsString() @Length(2, 120) @Matches(/\S/) reference!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ReservationLineDto) lines!: ReservationLineDto[];
}
export class TransferLineDto {
  @IsUUID() productId!: string;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(0.0001) @Max(999999999) quantity!: number;
}
export class CreateTransferDto {
  @IsUUID() fromWarehouseId!: string;
  @IsUUID() toWarehouseId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => TransferLineDto) lines!: TransferLineDto[];
}
