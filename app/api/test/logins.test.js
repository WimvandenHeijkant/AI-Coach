import assert from 'node:assert/strict';
import { test } from 'node:test';
import { awaitReturn, loginState, requestLogin, returned, takeCredentials } from '../src/crawlers/logins.js';

test('a code is only accepted from a sign-in that started here, once', () => {
  returned('w', 'x', { code: 'stolen' });
  assert.equal(loginState('w'), null);
  awaitReturn('w', 'secret');
  returned('w', 'wrong', { code: 'stolen' });
  assert.equal(takeCredentials('w'), null);
  returned('w', 'secret', { code: 'good' });
  returned('w', 'secret', { code: 'again' });
  assert.deepEqual(takeCredentials('w'), { code: 'good' });
  assert.equal(takeCredentials('w'), null);
});

test('access not given', () => {
  awaitReturn('w', 's');
  returned('w', 's', null);
  assert.equal(loginState('w').state, 'failed');
});

test('a password is handed over once', () => {
  requestLogin('g', { email: 'a', password: 'b' });
  assert.deepEqual(takeCredentials('g'), { email: 'a', password: 'b' });
  assert.equal(takeCredentials('g'), null);
});
