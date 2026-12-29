import { describe } from 'vitest';
import { authSuite } from '../shared/auth.ts';
import { worker } from './worker.ts';

describe('workerd: auth', () =>
  authSuite({
    call: (u, i) => worker.fetch(new Request(u, i)),
    ipHeader: 'cf-connecting-ip',
    cookieName: '__Host-harriman',
    secure: true,
  }));
