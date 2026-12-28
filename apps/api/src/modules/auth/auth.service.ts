import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { PrismaService } from '../../database/prisma.service.js';
import type { RegisterDto, LoginDto } from './auth.dto.js';

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService, private readonly jwt: JwtService) {}

  async register(input: RegisterDto) {
    const email = input.email.trim().toLowerCase();
    const hash = await argon2.hash(input.password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
    try {
      const result = await this.prisma.$transaction(async (tx) => {
        const workspace = await tx.$queryRaw<Array<{id:string}>>`
          INSERT INTO workspaces (name, slug) VALUES (${input.workspaceName.trim()}, ${input.workspaceSlug}) RETURNING id::text AS id`;
        const workspaceId = workspace[0]!.id;
        const users = await tx.$queryRaw<Array<{id:string}>>`
          INSERT INTO users (email, full_name, password_hash) VALUES (${email}, ${input.fullName.trim()}, ${hash}) RETURNING id::text AS id`;
        const userId = users[0]!.id;
        const members = await tx.$queryRaw<Array<{id:string;role:string}>>`
          INSERT INTO memberships (workspace_id, user_id, role) VALUES (${workspaceId}::uuid, ${userId}::uuid, 'OWNER') RETURNING id::text AS id, role`;
        await tx.$executeRaw`
          INSERT INTO warehouses (workspace_id, code, name, is_transit)
          VALUES (${workspaceId}::uuid, 'TRANSIT', 'In transit', true), (${workspaceId}::uuid, 'MAIN', 'Main warehouse', false)`;
        return { workspaceId, userId, membershipId: members[0]!.id, role: members[0]!.role };
      }, { isolationLevel: 'Serializable' });
      return this.issue(result, email);
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('unique') || message.includes('duplicate')) throw new ConflictException('That email or workspace slug is already registered.');
      throw error;
    }
  }

  async login(input: LoginDto) {
    const rows = await this.prisma.$queryRaw<Array<{ user_id:string; membership_id:string; workspace_id:string; role:string; email:string; password_hash:string }>>`
      SELECT u.id::text AS user_id, m.id::text AS membership_id, m.workspace_id::text AS workspace_id,
             m.role, u.email, u.password_hash
      FROM users u JOIN memberships m ON m.user_id = u.id JOIN workspaces w ON w.id = m.workspace_id
      WHERE lower(u.email) = ${input.email.trim().toLowerCase()} AND w.slug = ${input.workspaceSlug} AND m.status = 'active'
      ORDER BY m.created_at ASC LIMIT 1`;
    const row = rows[0];
    if (!row || !(await argon2.verify(row.password_hash, input.password))) throw new UnauthorizedException('Email, workspace or password is incorrect.');
    return this.issue({ userId: row.user_id, membershipId: row.membership_id, workspaceId: row.workspace_id, role: row.role }, row.email);
  }

  private async issue(data: { userId: string; membershipId: string; workspaceId: string; role: string }, email: string) {
    const accessToken = await this.jwt.signAsync({ sub: data.userId, membershipId: data.membershipId, workspaceId: data.workspaceId });
    return { accessToken, tokenType: 'Bearer', expiresIn: process.env['JWT_ACCESS_TTL'] ?? '15m', user: { id: data.userId, email }, workspace: { id: data.workspaceId }, role: data.role };
  }
}
