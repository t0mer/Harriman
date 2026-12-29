import { describe } from 'vitest';
import { healthzSuite } from '../shared/healthz.ts';
import { makeApp } from './testApp.ts';

const { app } = makeApp();
describe('node: /healthz', () => healthzSuite((p, i) => Promise.resolve(app.request(p, i))));
