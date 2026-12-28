import { SetMetadata } from '@nestjs/common';
import type { WorkspaceRole } from './auth.types.js';
export const ROLES_KEY = 'workspace_roles';
export const Roles = (...roles: WorkspaceRole[]) => SetMetadata(ROLES_KEY, roles);
