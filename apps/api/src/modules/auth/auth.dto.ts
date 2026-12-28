import { IsEmail, IsString, Length, Matches } from 'class-validator';

const WORKSPACE_SLUG = /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/;

export class RegisterDto {
  @IsString() @Length(2, 120) @Matches(/\S/) workspaceName!: string;
  @IsString() @Length(3, 50) @Matches(WORKSPACE_SLUG) workspaceSlug!: string;
  @IsString() @Length(2, 120) @Matches(/\S/) fullName!: string;
  @IsEmail() email!: string;
  @IsString() @Length(14, 128) password!: string;
}

export class LoginDto {
  @IsEmail() email!: string;
  @IsString() @Length(3, 50) @Matches(WORKSPACE_SLUG) workspaceSlug!: string;
  @IsString() @Length(1, 128) password!: string;
}
