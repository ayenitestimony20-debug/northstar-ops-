import { Body, Controller, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service.js';
import { LoginDto, RegisterDto } from './auth.dto.js';

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}
  @Post('register') @Throttle({ default: { limit: 5, ttl: 60_000 } }) @ApiOperation({ summary: 'Create a workspace and its owner account' })
  register(@Body() body: RegisterDto) { return this.auth.register(body); }
  @Post('login') @Throttle({ default: { limit: 8, ttl: 60_000 } }) @ApiOperation({ summary: 'Create a short-lived access token' })
  login(@Body() body: LoginDto) { return this.auth.login(body); }
}
