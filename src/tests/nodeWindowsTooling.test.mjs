import assert from 'node:assert/strict';
import test from 'node:test';
import { withWindowsUserInfoFallback } from '../../scripts/node-test-user-info.mjs';

test('tsx user lookup preserves successful native results', () => {
  const native = { username: 'native-user' };
  assert.equal(withWindowsUserInfoFallback(() => native, 'win32', {})(), native);
});

test('tsx user lookup handles only the Windows account lookup error with a username', () => {
  const accountError = Object.assign(new Error('lookup failed'), {
    code: 'ERR_SYSTEM_ERROR', info: { syscall: 'uv_os_get_passwd', code: 'ENOMEM' },
  });
  const fail = () => { throw accountError; };
  assert.equal(withWindowsUserInfoFallback(fail, 'win32', { USERNAME: 'test-user' })().username, 'test-user');
  assert.throws(withWindowsUserInfoFallback(fail, 'linux', { USERNAME: 'test-user' }), (error) => error === accountError);
  assert.throws(withWindowsUserInfoFallback(fail, 'win32', {}), (error) => error === accountError);
  assert.throws(withWindowsUserInfoFallback(() => { throw new RangeError('unrelated'); }, 'win32', { USERNAME: 'test-user' }), RangeError);
});
