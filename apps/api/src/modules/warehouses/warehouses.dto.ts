import { IsString, Length, Matches } from 'class-validator';

export class CreateWarehouseDto {
  @IsString() @Matches(/^[A-Z0-9-]{2,20}$/) code!: string;
  @IsString() @Length(2, 120) @Matches(/\S/) name!: string;
}
