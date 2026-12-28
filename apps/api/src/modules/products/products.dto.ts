import { IsIn, IsNumber, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
export class CreateProductDto {
  @IsString() @Length(2, 64) @Matches(/^[A-Za-z0-9][A-Za-z0-9._/-]{1,63}$/) sku!: string;
  @IsString() @Length(2, 180) @Matches(/\S/) name!: string;
  @IsOptional() @IsString() @Length(0, 1000) description?: string;
  @IsString() @IsIn(['each','kg','g','l','ml','m','box','pack']) unit!: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(999999999999) reorderPoint?: number;
}
