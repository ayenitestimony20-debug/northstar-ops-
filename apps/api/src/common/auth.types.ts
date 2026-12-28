export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MANAGER' | 'OPERATOR' | 'VIEWER';
export interface AuthContext { userId: string; membershipId: string; workspaceId: string; role: WorkspaceRole; email: string; }

// Keep the request shape structural so the API does not rely on an implicit
// Express type package merely to access the bearer header and verified context.
export interface AuthenticatedRequest {
  headers: { authorization?: string | string[]; [key: string]: string | string[] | undefined };
  auth?: AuthContext;
}
