import crypto from 'node:crypto';
import { pool } from '../db/pool.js';
import { AppError } from '../errors.js';
import { config } from '../config.js';
import { DEFAULT_TENANT_ID } from '../db/schema.js';
import { hashPassword, verifyPassword } from './password.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
}

export interface Team {
  id: string;
  name: string;
  slug: string | null;
  role: string;
}

export interface AuthSession {
  user: AuthUser;
  teams: Team[];
  tenantId: string;
  token: string;
}

export interface TeamMember {
  userId: string;
  email: string;
  name: string;
  role: string;
  joinedAt: string;
}

export interface TeamInvite {
  id: string;
  email: string;
  role: string;
  expiresAt: string;
  createdAt: string;
}

const SESSION_DAYS = 30;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function assertCredentials(email: string, password: string): void {
  if (!EMAIL_RE.test(email)) throw new AppError('Enter a valid email', 400, 'validation_error');
  if (password.length < 8) throw new AppError('Password must be at least 8 characters', 400, 'validation_error');
}

async function teamsForUser(userId: string): Promise<Team[]> {
  const { rows } = await pool.query(
    `SELECT t.id, t.name, t.slug, m.role
     FROM team_members m JOIN tenants t ON t.id = m.tenant_id
     WHERE m.user_id = $1 ORDER BY m.created_at`,
    [userId]
  );
  return rows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    slug: row.slug ? String(row.slug) : null,
    role: String(row.role)
  }));
}

async function createSession(userId: string, tenantId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await pool.query(
    `INSERT INTO auth_sessions (id, user_id, token_hash, current_tenant_id, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [crypto.randomUUID(), userId, tokenHash, tenantId, expiresAt]
  );
  return { token, expiresAt };
}

export async function register(input: {
  email: string;
  password: string;
  name: string;
  teamName: string;
}): Promise<AuthSession> {
  const email = normalizeEmail(input.email);
  const password = input.password;
  const name = input.name.trim();
  const teamName = input.teamName.trim();
  assertCredentials(email, password);
  if (!name) throw new AppError('Name is required', 400, 'validation_error');
  if (!teamName) throw new AppError('Team name is required', 400, 'validation_error');

  const userId = crypto.randomUUID();
  const tenantId = crypto.randomUUID();
  const slug = `${teamName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'team'}-${crypto.randomBytes(3).toString('hex')}`;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO users (id, email, name, password_hash) VALUES ($1, $2, $3, $4)`,
      [userId, email, name.slice(0, 80), hashPassword(password)]
    );
    await client.query(
      `INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3)`,
      [tenantId, teamName.slice(0, 80), slug]
    );
    await client.query(
      `INSERT INTO team_members (tenant_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [tenantId, userId]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if ((error as { code?: string }).code === '23505') {
      throw new AppError('Email already registered', 409, 'email_exists');
    }
    throw error;
  } finally {
    client.release();
  }

  const session = await createSession(userId, tenantId);
  return {
    user: { id: userId, email, name },
    teams: await teamsForUser(userId),
    tenantId,
    token: session.token
  };
}

export async function login(emailInput: string, password: string): Promise<AuthSession> {
  const email = normalizeEmail(emailInput);
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  const user = rows[0];
  if (!user || !verifyPassword(password, String(user.password_hash))) {
    throw new AppError('Invalid email or password', 401, 'invalid_credentials');
  }
  const teams = await teamsForUser(String(user.id));
  if (!teams.length) throw new AppError('No team for this user', 403, 'no_team');
  const session = await createSession(String(user.id), teams[0].id);
  return {
    user: { id: String(user.id), email: String(user.email), name: String(user.name) },
    teams,
    tenantId: teams[0].id,
    token: session.token
  };
}

export async function resolveSession(token: string | undefined): Promise<AuthSession | null> {
  if (!token) return null;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const { rows } = await pool.query(
    `SELECT s.current_tenant_id, u.id, u.email, u.name
     FROM auth_sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash]
  );
  if (!rows[0]) return null;
  const user: AuthUser = {
    id: String(rows[0].id),
    email: String(rows[0].email),
    name: String(rows[0].name)
  };
  const teams = await teamsForUser(user.id);
  const tenantId = String(rows[0].current_tenant_id);
  if (!teams.some((team) => team.id === tenantId)) return null;
  return { user, teams, tenantId, token };
}

export async function logout(token: string | undefined): Promise<void> {
  if (!token) return;
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  await pool.query('DELETE FROM auth_sessions WHERE token_hash = $1', [tokenHash]);
}

export async function switchTeam(token: string, tenantId: string): Promise<AuthSession> {
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const { rows } = await pool.query(
    `SELECT s.user_id, s.expires_at, u.email, u.name
     FROM auth_sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash]
  );
  const row = rows[0];
  if (!row) throw new AppError('Session expired', 401, 'unauthorized');
  const member = await pool.query(
    'SELECT 1 FROM team_members WHERE user_id = $1 AND tenant_id = $2',
    [row.user_id, tenantId]
  );
  if (!member.rowCount) throw new AppError('Not a member of this team', 403, 'forbidden');
  await pool.query('UPDATE auth_sessions SET current_tenant_id = $2 WHERE token_hash = $1', [
    tokenHash,
    tenantId
  ]);
  const user: AuthUser = {
    id: String(row.user_id),
    email: String(row.email),
    name: String(row.name)
  };
  return { user, teams: await teamsForUser(user.id), tenantId, token };
}

export async function createTeam(token: string, name: string): Promise<Team> {
  const session = await resolveSession(token);
  if (!session) throw new AppError('Unauthorized', 401, 'unauthorized');
  const teamName = name.trim();
  if (!teamName) throw new AppError('Team name is required', 400, 'validation_error');
  const tenantId = crypto.randomUUID();
  const slug = `${teamName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'team'}-${crypto.randomBytes(3).toString('hex')}`;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3)', [tenantId, teamName.slice(0, 80), slug]);
    await client.query(
      `INSERT INTO team_members (tenant_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [tenantId, session.user.id]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  return { id: tenantId, name: teamName, slug, role: 'owner' };
}

async function membershipRole(userId: string, tenantId: string): Promise<string | null> {
  const { rows } = await pool.query(
    'SELECT role FROM team_members WHERE user_id = $1 AND tenant_id = $2',
    [userId, tenantId]
  );
  return rows[0] ? String(rows[0].role) : null;
}

export async function listMembers(tenantId: string): Promise<TeamMember[]> {
  const { rows } = await pool.query(
    `SELECT m.user_id, u.email, u.name, m.role, m.created_at
     FROM team_members m JOIN users u ON u.id = m.user_id
     WHERE m.tenant_id = $1 ORDER BY m.created_at`,
    [tenantId]
  );
  return rows.map((row) => ({
    userId: String(row.user_id),
    email: String(row.email),
    name: String(row.name),
    role: String(row.role),
    joinedAt: new Date(String(row.created_at)).toISOString()
  }));
}

export async function createInvite(
  userId: string,
  tenantId: string,
  emailInput: string,
  role = 'member'
): Promise<{ invite: TeamInvite; token: string }> {
  if ((await membershipRole(userId, tenantId)) !== 'owner') {
    throw new AppError('Only the team owner can invite members', 403, 'forbidden');
  }
  const email = normalizeEmail(emailInput);
  if (!EMAIL_RE.test(email)) throw new AppError('Enter a valid email', 400, 'validation_error');
  if (!['member', 'owner'].includes(role)) role = 'member';

  const existing = await pool.query(
    `SELECT 1 FROM team_members m JOIN users u ON u.id = m.user_id
     WHERE m.tenant_id = $1 AND u.email = $2`,
    [tenantId, email]
  );
  if (existing.rowCount) throw new AppError('This person is already a member', 409, 'already_member');

  const pending = await pool.query(
    `SELECT 1 FROM team_invites
     WHERE tenant_id = $1 AND email = $2 AND accepted_at IS NULL AND expires_at > now()`,
    [tenantId, email]
  );
  if (pending.rowCount) throw new AppError('An invite is already pending', 409, 'invite_pending');

  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const { rows } = await pool.query(
    `INSERT INTO team_invites (id, tenant_id, email, role, token_hash, invited_by, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, email, role, expires_at, created_at`,
    [id, tenantId, email, role, tokenHash, userId, expiresAt]
  );
  return {
    token,
    invite: {
      id: String(rows[0].id),
      email: String(rows[0].email),
      role: String(rows[0].role),
      expiresAt: new Date(String(rows[0].expires_at)).toISOString(),
      createdAt: new Date(String(rows[0].created_at)).toISOString()
    }
  };
}

export async function listInvites(userId: string, tenantId: string): Promise<TeamInvite[]> {
  if ((await membershipRole(userId, tenantId)) !== 'owner') {
    throw new AppError('Only the team owner can view invites', 403, 'forbidden');
  }
  const { rows } = await pool.query(
    `SELECT id, email, role, expires_at, created_at
     FROM team_invites
     WHERE tenant_id = $1 AND accepted_at IS NULL AND expires_at > now()
     ORDER BY created_at DESC`,
    [tenantId]
  );
  return rows.map((row) => ({
    id: String(row.id),
    email: String(row.email),
    role: String(row.role),
    expiresAt: new Date(String(row.expires_at)).toISOString(),
    createdAt: new Date(String(row.created_at)).toISOString()
  }));
}

export async function acceptInvite(
  token: string,
  user: { id: string; email: string }
): Promise<{ team: Team; role: string }> {
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const { rows } = await pool.query(
    `SELECT i.*, t.name, t.slug
     FROM team_invites i JOIN tenants t ON t.id = i.tenant_id
     WHERE i.token_hash = $1 AND i.accepted_at IS NULL AND i.expires_at > now()`,
    [tokenHash]
  );
  const invite = rows[0];
  if (!invite) throw new AppError('Invite is invalid or expired', 400, 'invalid_invite');
  if (String(invite.email) !== normalizeEmail(user.email)) {
    throw new AppError('This invite belongs to another email', 403, 'invite_wrong_user');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO team_members (tenant_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (tenant_id, user_id) DO NOTHING`,
      [invite.tenant_id, user.id, invite.role]
    );
    await client.query('UPDATE team_invites SET accepted_at = now() WHERE id = $1', [invite.id]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  return {
    team: {
      id: String(invite.tenant_id),
      name: String(invite.name),
      slug: invite.slug ? String(invite.slug) : null,
      role: String(invite.role)
    },
    role: String(invite.role)
  };
}

export async function removeMember(
  actorId: string,
  tenantId: string,
  targetUserId: string
): Promise<void> {
  if ((await membershipRole(actorId, tenantId)) !== 'owner') {
    throw new AppError('Only the team owner can remove members', 403, 'forbidden');
  }
  if (actorId === targetUserId) {
    throw new AppError('You cannot remove yourself', 400, 'cannot_remove_self');
  }
  const target = await membershipRole(targetUserId, tenantId);
  if (!target) throw new AppError('Member not found', 404, 'not_found');
  if (target === 'owner') {
    throw new AppError('Transfer ownership before removing an owner', 400, 'cannot_remove_owner');
  }
  await pool.query('DELETE FROM team_members WHERE user_id = $1 AND tenant_id = $2', [
    targetUserId,
    tenantId
  ]);
}

export async function transferOwnership(
  actorId: string,
  tenantId: string,
  targetUserId: string
): Promise<void> {
  if ((await membershipRole(actorId, tenantId)) !== 'owner') {
    throw new AppError('Only the team owner can transfer ownership', 403, 'forbidden');
  }
  if (actorId === targetUserId) {
    throw new AppError('You are already the owner', 400, 'already_owner');
  }
  if ((await membershipRole(targetUserId, tenantId)) !== 'member') {
    throw new AppError('Target must be a member of this team', 404, 'not_found');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE team_members SET role = 'member' WHERE tenant_id = $1 AND user_id = $2`,
      [tenantId, actorId]
    );
    await client.query(
      `UPDATE team_members SET role = 'owner' WHERE tenant_id = $1 AND user_id = $2`,
      [tenantId, targetUserId]
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function revokeInvite(
  actorId: string,
  tenantId: string,
  inviteId: string
): Promise<boolean> {
  if ((await membershipRole(actorId, tenantId)) !== 'owner') {
    throw new AppError('Only the team owner can revoke invites', 403, 'forbidden');
  }
  const result = await pool.query(
    'DELETE FROM team_invites WHERE id = $1 AND tenant_id = $2 AND accepted_at IS NULL',
    [inviteId, tenantId]
  );
  return (result.rowCount || 0) > 0;
}

/** Local/demo only: attach a known user to the seeded tenant. */
export async function ensureDemoUser(): Promise<void> {
  if (!config.seedDemo) return;
  const email = normalizeEmail(process.env.DEMO_EMAIL || 'demo@opspilot.local');
  const password = process.env.DEMO_PASSWORD || 'demo1234';
  const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
  let userId = existing.rows[0]?.id;
  if (!userId) {
    userId = crypto.randomUUID();
    await pool.query(
      'INSERT INTO users (id, email, name, password_hash) VALUES ($1, $2, $3, $4)',
      [userId, email, 'Demo owner', hashPassword(password)]
    );
  }
  await pool.query(
    `INSERT INTO team_members (tenant_id, user_id, role)
     VALUES ($1, $2, 'owner') ON CONFLICT (tenant_id, user_id) DO NOTHING`,
    [DEFAULT_TENANT_ID, userId]
  );
}
