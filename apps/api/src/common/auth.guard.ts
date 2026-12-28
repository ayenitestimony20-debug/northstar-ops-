import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../database/prisma.service.js';
import type { AuthenticatedRequest, WorkspaceRole } from './auth.types.js';

interface AccessClaims { sub?: string; membershipId?: string; workspaceId?: string; }

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const header = request.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
      throw new UnauthorizedException('Bearer access token required.');
    }
    try {
      const claims = await this.jwt.verifyAsync<AccessClaims>(header.slice(7));
      if (!claims.sub || !claims.membershipId || !claims.workspaceId) throw new Error('Incomplete access claims.');
      const rows = await this.prisma.$queryRaw<Array<{ user_id: string; membership_id: string; workspace_id: string; role: WorkspaceRole; email: string }>>`
        SELECT u.id::text AS user_id, m.id::text AS membership_id, m.workspace_id::text AS workspace_id,
               m.role, u.email
        FROM memberships m JOIN users u ON u.id = m.user_id
        WHERE m.id = ${claims.membershipId}::uuid AND m.user_id = ${claims.sub}::uuid
          AND m.workspace_id = ${claims.workspaceId}::uuid AND m.status = 'active'
        LIMIT 1`;
      const member = rows[0];
      if (!member) throw new Error('Membership is no longer active.');
      request.auth = { userId: member.user_id, membershipId: member.membership_id, workspaceId: member.workspace_id, role: member.role, email: member.email };
      return true;
    } catch {
      throw new UnauthorizedException('Access token is invalid, expired or revoked.');
    }
  }
}
