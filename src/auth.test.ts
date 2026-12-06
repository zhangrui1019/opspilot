import test from 'node:test';
import assert from 'node:assert/strict';
import { initialize } from './db.js';
import { hashPassword, verifyPassword } from './auth/password.js';
import {
  acceptInvite,
  createInvite,
  createTeam,
  listMembers,
  login,
  removeMember,
  register,
  resolveSession,
  switchTeam,
  transferOwnership
} from './auth/service.js';
import { AppError } from './errors.js';

test('hashes and verifies passwords', () => {
  const stored = hashPassword('correct horse battery staple');
  assert.equal(verifyPassword('correct horse battery staple', stored), true);
  assert.equal(verifyPassword('wrong password', stored), false);
});

test('registers a user, creates a team, and resolves the session', async () => {
  await initialize();
  const email = `user-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`;
  const session = await register({
    email,
    password: 'password123',
    name: 'Test User',
    teamName: 'Test Team'
  });
  assert.equal(session.user.email, email);
  assert.equal(session.teams.length, 1);

  const resolved = await resolveSession(session.token);
  assert.equal(resolved?.tenantId, session.tenantId);

  const loggedIn = await login(email, 'password123');
  assert.equal(loggedIn.user.id, session.user.id);

  const second = await createTeam(loggedIn.token, 'Second Team');
  const switched = await switchTeam(loggedIn.token, second.id);
  assert.equal(switched.tenantId, second.id);
});

test('rejects switching into a team the user does not belong to', async () => {
  const one = await register({
    email: `one-${Date.now()}@example.com`,
    password: 'password123',
    name: 'One',
    teamName: 'One Team'
  });
  const two = await register({
    email: `two-${Date.now()}@example.com`,
    password: 'password123',
    name: 'Two',
    teamName: 'Two Team'
  });
  await assert.rejects(
    () => switchTeam(one.token, two.tenantId),
    (error) => error instanceof AppError
  );
});

test('owner invites a member and the member accepts', async () => {
  const stamp = Date.now();
  const owner = await register({
    email: `owner-${stamp}@example.com`,
    password: 'password123',
    name: 'Owner',
    teamName: 'Invite Team'
  });
  const outsider = await register({
    email: `outsider-${stamp}@example.com`,
    password: 'password123',
    name: 'Outsider',
    teamName: 'Outsider Team'
  });

  const created = await createInvite(
    owner.user.id,
    owner.tenantId,
    `outsider-${stamp}@example.com`
  );
  assert.equal(created.invite.email, `outsider-${stamp}@example.com`);

  const accepted = await acceptInvite(created.token, outsider.user);
  assert.equal(accepted.team.id, owner.tenantId);
  assert.equal(accepted.role, 'member');

  const members = await listMembers(owner.tenantId);
  assert.equal(members.length, 2);

  await assert.rejects(
    () => createInvite(outsider.user.id, owner.tenantId, `third-${stamp}@example.com`),
    (error) => error instanceof AppError
  );
});

test('owner can remove a member and transfer ownership', async () => {
  const stamp = Date.now();
  const owner = await register({
    email: `owner-rm-${stamp}@example.com`,
    password: 'password123',
    name: 'Owner',
    teamName: 'Removal Team'
  });
  const member = await register({
    email: `member-rm-${stamp}@example.com`,
    password: 'password123',
    name: 'Member',
    teamName: 'Member Team'
  });
  const invite = await createInvite(owner.user.id, owner.tenantId, member.user.email);
  await acceptInvite(invite.token, member.user);

  await assert.rejects(
    () => removeMember(owner.user.id, owner.tenantId, owner.user.id),
    (error) => error instanceof AppError
  );

  await transferOwnership(owner.user.id, owner.tenantId, member.user.id);
  const members = await listMembers(owner.tenantId);
  assert.equal(members.find((item) => item.userId === member.user.id)?.role, 'owner');
  assert.equal(members.find((item) => item.userId === owner.user.id)?.role, 'member');

  await removeMember(member.user.id, owner.tenantId, owner.user.id);
  assert.equal((await listMembers(owner.tenantId)).length, 1);
});
