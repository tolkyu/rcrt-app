import { describe, expect, it } from 'vitest';
import {
  parseCronScheduleConfig,
  scheduledMessage,
} from '../../../scripts/cron-schedule';

const valid = {
  APP_URL: 'https://app.fixture.test/',
  CRON_SECRET: ` ${'s'.repeat(32)}\n`,
};

describe('cron schedule settings [ADR-025 7.5]', () => {
  it('keeps the origin and trims the secret like the route check does', () => {
    expect(parseCronScheduleConfig(valid)).toEqual({
      appUrl: 'https://app.fixture.test',
      secret: 's'.repeat(32),
    });
  });

  it('names the target in the success line and never the secret', () => {
    const line = scheduledMessage(parseCronScheduleConfig(valid));
    expect(line).toContain('https://app.fixture.test');
    expect(line).not.toContain('s'.repeat(32));
  });

  it.each([
    ['APP_URL', 'http://app.fixture.test'],
    ['APP_URL', 'https://localhost:3000'],
    ['APP_URL', 'https://127.0.0.1'],
    ['CRON_SECRET', 'short-secret'],
  ])('refuses %s without echoing the value', (name, value) => {
    expect(() => parseCronScheduleConfig({ ...valid, [name]: value })).toThrow(
      new Error(`Invalid environment variables: ${name}`),
    );
  });
});
