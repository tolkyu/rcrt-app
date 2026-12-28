import { spawn } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import newman, { type NewmanRunSummary } from 'newman';
import { requireLoopbackUrl } from '../tests/support/loopback';
import {
  removeThrowawayPlaces,
  removeThrowawayPositions,
} from '../tests/postman/cleanup';
import {
  createProbationFixture,
  type ProbationFixture,
} from '../tests/postman/probation-fixture';
import { signInForApi, type ApiSession } from '../tests/postman/sessions';
import { API_USERS } from '../tests/postman/users';
import { testedFolders, type PmCollection } from './postman-cases';

const root = resolve(import.meta.dirname, '..');
const PORT = 3100;
const ORIGIN = `http://localhost:${PORT}`;
const COLLECTION = resolve(root, 'tests/postman/collection.json');
const JUNIT = resolve(root, 'test-results/newman/junit.xml');
const RENEWED_JUNIT = resolve(root, 'test-results/newman/junit-renewed.xml');
const FIXTURE_JUNIT = resolve(root, 'test-results/newman/junit-probation.xml');
const FIXTURE_FOLDER = 'Probation';
const RENEW_SESSIONS_AT = 'Comments';

type LoadEnvConfig = (
  dir: string,
  dev: boolean,
  log: { info: () => void; error: (...args: unknown[]) => void },
) => unknown;

function loadLocalEnv() {
  const fromNext = createRequire(
    createRequire(import.meta.url).resolve('next/package.json'),
  );
  const { loadEnvConfig } = fromNext('@next/env') as {
    loadEnvConfig: LoadEnvConfig;
  };
  loadEnvConfig(root, false, { info: () => {}, error: console.error });
  if (process.env.VERCEL_ENV)
    throw new Error('test:api runs only outside Vercel (VERCEL_ENV is set)');
  return {
    SUPABASE_URL: requireLoopbackUrl('SUPABASE_URL', process.env.SUPABASE_URL),
    DATABASE_URL: requireLoopbackUrl('DATABASE_URL', process.env.DATABASE_URL),
  };
}

function newestMtime(dir: string): number {
  return readdirSync(dir, { withFileTypes: true }).reduce((newest, entry) => {
    const path = join(dir, entry.name);
    const mtime = entry.isDirectory()
      ? newestMtime(path)
      : statSync(path).mtimeMs;
    return Math.max(newest, mtime);
  }, 0);
}

function warnIfStaleBuild() {
  const built = statSync(resolve(root, '.next/BUILD_ID'), {
    throwIfNoEntry: false,
  });
  if (!built) throw new Error('No production build; run `pnpm build` first');
  const source = Math.max(
    ...['app', 'server', 'lib'].map((d) => newestMtime(resolve(root, d))),
  );
  if (source > built.mtimeMs)
    console.warn('Warning: sources are newer than .next; run `pnpm build`.');
}

function assertPortFree() {
  return new Promise<void>((done, fail) => {
    const probe = createServer();
    probe.once('error', () => fail(new Error(`Port ${PORT} busy`)));
    probe.listen(PORT, '127.0.0.1', () => probe.close(() => done()));
  });
}

async function healthy() {
  try {
    const response = await fetch(`${ORIGIN}/api/health`, {
      signal: AbortSignal.timeout(2_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function startServer(env: Record<string, string>) {
  return spawn(
    process.execPath,
    [
      resolve(root, 'node_modules/next/dist/bin/next'),
      'start',
      '--port',
      String(PORT),
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        ...env,
        APP_ENV: 'test',
        APP_URL: ORIGIN,
        AUTH_GOOGLE_ENABLED: 'false',
        NEXT_TELEMETRY_DISABLED: '1',
      },
      stdio: ['ignore', 'ignore', 'inherit'],
      detached: process.platform !== 'win32',
    },
  );
}
type Server = ReturnType<typeof startServer>;

function stopServer(server: Server) {
  if (server.exitCode !== null || server.pid === undefined) return;
  if (process.platform === 'win32') server.kill();
  else process.kill(-server.pid, 'SIGTERM');
}

async function waitForServer(server: Server) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (server.exitCode !== null)
      throw new Error(`next start exited with code ${server.exitCode}`);
    if (await healthy()) return;
    await delay(250);
  }
  throw new Error(`${ORIGIN}/api/health did not answer within 60 s`);
}

async function signInAll(
  sessions: Map<string, ApiSession>,
  needed: (key: string) => boolean = () => true,
) {
  const byEmail = new Map<string, [string, (typeof API_USERS)[string]][]>();
  for (const entry of Object.entries(API_USERS).filter(([key]) => needed(key)))
    byEmail.set(entry[1].email, [
      ...(byEmail.get(entry[1].email) ?? []),
      entry,
    ]);
  const results = await Promise.allSettled(
    [...byEmail.values()].map(async (group) => {
      for (const [key, user] of group)
        sessions.set(key, await signInForApi(ORIGIN, user.email, user.totp));
    }),
  );
  const failed = results.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
}

function environment(sessions: Map<string, ApiSession>) {
  return [
    { key: 'origin', value: ORIGIN },
    ...[...sessions].flatMap(([key, session]) => [
      { key: `token_${key}`, value: session.token },
      ...(API_USERS[key]?.totp
        ? [{ key: `token_${key}_aal1`, value: session.aal1Token }]
        : []),
      ...(API_USERS[key]?.cookie
        ? [{ key: `cookie_${key}`, value: session.cookie }]
        : []),
    ]),
  ];
}

async function closeAll(sessions: Map<string, ApiSession>) {
  const closed = await Promise.allSettled(
    [...sessions.values()].map((session) => session.close()),
  );
  sessions.clear();
  return closed.every((r) => r.status === 'fulfilled' && r.value);
}

const readCollection = () =>
  JSON.parse(readFileSync(COLLECTION, 'utf8')) as PmCollection;

function folderGroups() {
  const folders = testedFolders(readCollection()).filter(
    (folder) => folder !== FIXTURE_FOLDER,
  );
  const renewAt = folders.indexOf(RENEW_SESSIONS_AT);
  if (renewAt < 1)
    throw new Error(`The collection has no tested ${RENEW_SESSIONS_AT} folder`);
  return { first: folders.slice(0, renewAt), second: folders.slice(renewAt) };
}

function usesSession(folders: string[]) {
  const text = JSON.stringify(
    readCollection().item.filter((folder) => folders.includes(folder.name)),
  );
  return (key: string) =>
    [`{{token_${key}}}`, `{{token_${key}_aal1}}`, `{{cookie_${key}}}`].some(
      (variable) => text.includes(variable),
    );
}

function testedItems(include: (folder: string) => boolean) {
  const collection = readCollection();
  const folders = testedFolders(collection).filter(include);
  if (!folders.length) throw new Error('The collection has no tested folders');
  const items = collection.item
    .filter((folder) => folders.includes(folder.name))
    .flatMap((folder) => (folder.item ?? []).map((item) => item.name));
  return { folders, items };
}

function runNewman(
  folders: string[],
  envVar: { key: string; value: string }[],
  junit: string,
) {
  return new Promise<NewmanRunSummary>((done, fail) => {
    newman.run(
      {
        collection: COLLECTION,
        envVar,
        folder: folders,
        reporters: ['cli', 'junit'],
        reporter: { junit: { export: junit } },
        timeoutRequest: 30_000,
        ignoreRedirects: true,
      },
      (error, summary) => (error ? fail(error) : done(summary)),
    );
  });
}

function verdict(summary: NewmanRunSummary, items: string[]): boolean {
  const answered = new Set(
    summary.run.executions.filter((e) => e.response).map((e) => e.item.name),
  );
  const missing = items.filter((name) => !answered.has(name));
  if (missing.length) {
    console.error(`${missing.length} request(s) not executed:`);
    for (const name of missing) console.error(`  - ${name}`);
  }
  return summary.run.failures.length === 0 && !summary.error && !missing.length;
}

async function main() {
  const env = loadLocalEnv();
  warnIfStaleBuild();
  if (await healthy()) throw new Error(`Port ${PORT} busy`);
  await assertPortFree();
  const server = startServer(env);
  const sessions = new Map<string, ApiSession>();
  let fixture: Promise<ProbationFixture> | undefined;
  let latePassed = false;
  let cleaned: Promise<boolean> | undefined;
  const cleanup = () =>
    (cleaned ??= (async () => {
      const revoked = await closeAll(sessions);
      stopServer(server);
      if (!revoked)
        console.error('Warning: a test session was not revoked after logout.');
      const removed = await Promise.all([
        removeThrowawayPositions(process.env),
        removeThrowawayPlaces(process.env),
        !latePassed
          ? fixture?.then(
              (created) => created.cleanup(),
              () => undefined,
            )
          : undefined,
      ]).then(
        ([positions, places]) => {
          console.info(
            `Removed ${positions} throwaway positions and ${places} places.`,
          );
          return true;
        },
        (error: unknown) => {
          console.error(
            `Throwaway rows were not removed: ${error instanceof Error ? error.message : String(error)}`,
          );
          return false;
        },
      );
      return revoked && removed;
    })());
  const interrupt = () => void cleanup().finally(() => process.exit(130));
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  try {
    await waitForServer(server);
    await signInAll(sessions);
    const { first, second } = folderGroups();
    const run = async (folders: string[], junit: string) => {
      const tested = testedItems((folder) => folders.includes(folder));
      return verdict(
        await runNewman(tested.folders, environment(sessions), junit),
        tested.items,
      );
    };
    const firstPassed = await run(first, JUNIT);
    const renewed = await closeAll(sessions);
    if (!renewed)
      console.error('A test session of the first group was not revoked.');
    await signInAll(sessions, usesSession([...second, FIXTURE_FOLDER]));
    const secondPassed = await run(second, RENEWED_JUNIT);
    const late = testedItems((folder) => folder === FIXTURE_FOLDER);
    fixture = createProbationFixture(process.env);
    const { variables } = await fixture;
    latePassed = verdict(
      await runNewman(
        late.folders,
        [...environment(sessions), ...variables],
        FIXTURE_JUNIT,
      ),
      late.items,
    );
    return firstPassed && renewed && secondPassed && latePassed;
  } finally {
    if (!(await cleanup())) process.exitCode = 1;
  }
}

const passed = await main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  return false;
});
process.exit(passed && process.exitCode !== 1 ? 0 : 1);
