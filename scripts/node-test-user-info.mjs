import os from 'node:os';

export function withWindowsUserInfoFallback(userInfo, platform, env) {
  return (...args) => {
    try {
      return userInfo(...args);
    } catch (error) {
      if (
        platform !== 'win32' ||
        error?.code !== 'ERR_SYSTEM_ERROR' ||
        error.info?.syscall !== 'uv_os_get_passwd' ||
        error.info?.code !== 'ENOMEM' ||
        !env.USERNAME
      ) {
        throw error;
      }
      // tsx uses this name for its per-user IPC/cache paths.
      return { username: env.USERNAME, uid: -1, gid: -1, shell: null, homedir: os.homedir() };
    }
  };
}

if (process.platform === 'win32') {
  os.userInfo = withWindowsUserInfoFallback(os.userInfo, process.platform, process.env);
}
