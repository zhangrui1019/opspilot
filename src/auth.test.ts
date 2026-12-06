import test from 'node:test';
import assert from 'node:assert/strict';
import { initialize } from './db.js';
import { hashPassword, verifyPassword } from './auth/password.js';
import { createTeam, login, register, resolveSession, switchTeam } from './auth/service.js';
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
