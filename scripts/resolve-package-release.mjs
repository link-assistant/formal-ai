// Resolve a published package release without executing a workflow's arbitrary ref.
// Automated GITHUB_TOKEN releases need the CI completion event, because their
// release event is suppressed. Only a published tag belonging to that run is used.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const RELEASE_TAG = /^v[0-9]+\.[0-9]+\.[0-9]+$/;
const COMMIT_IDENTIFIER = /^[a-f0-9]{40,64}$/;

export const transientGithubServerFailure = message => /\bHTTP 50[234]\b/u.test(message);

function executeGithubRead(file, args, options) {
  try {
    return {status: 0, signal: null, cleanup_complete: true,
      stdout: execFileSync(file, args, {...options, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'pipe']}), stderr: Buffer.alloc(0)};
  } catch (error) {
    return {status: error.status ?? null, signal: error.signal ?? null,
      error: error.code ? error : undefined, timed_out: error.code === 'ETIMEDOUT',
      cleanup_complete: Number.isInteger(error.status) && !error.signal,
      stdout: error.stdout ?? Buffer.alloc(0), stderr: error.stderr ?? Buffer.alloc(0)};
  }
}

export class GithubObservationUnavailable extends Error {
  constructor(detail) {
    super('bounded GitHub observation failed: ' + JSON.stringify(detail));
    this.name = 'GithubObservationUnavailable';
    this.detail = detail;
  }
}

export function readGithubJson(endpoint, {
  hostname, timeout = 30000, maxBuffer = 2097152, environment = process.env,
  transport = executeGithubRead, retryTimeouts = false, deadlineMilliseconds, now = Date.now,
  pause = milliseconds => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds),
  report = record => console.error(JSON.stringify(record)),
} = {}) {
  assert(typeof endpoint === 'string' && endpoint.startsWith('repos/') && !/[\r\n\0]/u.test(endpoint));
  assert(Number.isSafeInteger(timeout) && timeout > 0 && timeout <= 30000);
  assert(Number.isSafeInteger(maxBuffer) && maxBuffer > 0 && maxBuffer <= 2097152);
  assert(hostname === undefined || hostname === 'github.com');
  assert(typeof retryTimeouts === 'boolean' && typeof now === 'function');
  assert(deadlineMilliseconds === undefined || Number.isSafeInteger(deadlineMilliseconds) && deadlineMilliseconds >= 0);
  const args = ['api', ...(hostname ? ['--hostname', hostname] : []), endpoint];
  const env = hostname ? {...environment, GH_HOST: hostname} : environment;
  const redact = value => environment.GH_TOKEN ? value.replaceAll(environment.GH_TOKEN, '***') : value;
  let lastDetail;
  const remaining = () => {
    const time = now();
    assert(Number.isSafeInteger(time) && time >= 0, 'GitHub observation clock must report finite milliseconds');
    return deadlineMilliseconds === undefined ? Infinity : deadlineMilliseconds - time;
  };
  const expired = () => {
    const detail = {operation: 'github-json-read', endpoint, attempt: 0, ...lastDetail,
      reason: 'deadline-expired', deadlineMilliseconds};
    report(detail);
    throw new GithubObservationUnavailable(detail);
  };
  for (let attempt = 1; attempt <= 3; attempt++) {
    const available = remaining();
    if (available <= 0) expired();
    // Only GET-shaped gh arguments exist here; no input, fields, shell or mutation method is accepted.
    const result = transport('gh', args, {env, timeout: Math.min(timeout, available), maxBuffer});
    const stderr = redact(result.stderr?.toString('utf8') ?? '');
    const clean = result.cleanup_complete === true && !result.error && !result.signal && !result.timed_out;
    const errorDetails = result.error ? Object.fromEntries(['name', 'message', 'errno', 'syscall']
      .filter(key => ['string', 'number', 'boolean'].includes(typeof result.error[key]))
      .map(key => [key, typeof result.error[key] === 'string' ? redact(result.error[key]).slice(-2048) : result.error[key]])) : undefined;
    const detail = {operation: 'github-json-read', endpoint, attempt, status: result.status,
      signal: result.signal, timedOut: result.timed_out, cleanupComplete: result.cleanup_complete,
      error: result.error?.code, errorDetails,
      stdout: redact(result.stdout?.toString('utf8') ?? '').slice(-2048), stderr: stderr.slice(-2048)};
    lastDetail = detail;
    if (remaining() <= 0) expired();
    if (clean && result.status === 0) {
      assert(result.stdout.length <= maxBuffer, 'GitHub observation response exceeds its byte bound');
      return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(result.stdout));
    }
    report(detail);
    const capturedTimeout = retryTimeouts && result.status === null && result.timed_out === true
      && result.error?.code === 'ETIMEDOUT' && ['SIGTERM', 'SIGKILL'].includes(result.signal)
      && !/\bHTTP [45][0-9]{2}\b/u.test(stderr);
    const unavailable = clean && transientGithubServerFailure(stderr) || capturedTimeout;
    if (unavailable && attempt === 3) throw new GithubObservationUnavailable(detail);
    assert(unavailable, 'bounded GitHub observation failed: ' + JSON.stringify(detail));
    const delayBudget = remaining();
    if (delayBudget <= 0) expired();
    pause(Math.min(attempt * 2000, delayBudget));
  }
}

/** Read JSON from GitHub with arguments kept separate from the command. */
export function githubJson(endpoint) {
  return readGithubJson(endpoint);
}

/** Search the original thirty-release window in bounded five-release pages. */
export function* packageReleaseCandidates(repository, readGithub) {
  for (let page = 1; page <= 6; page += 1) {
    const releases = readGithub('repos/' + repository + '/releases?per_page=5&page=' + page);
    if (!Array.isArray(releases) || releases.length > 5) throw new Error('Bounded release page required');
    yield* releases;
    if (releases.length < 5) return;
  }
}

/** Resolve checks, an explicit publication, or the release made by a main run. */
export function resolvePackageRelease(environment, readGithub = githubJson) {
  const event = environment.EVENT ?? '';
  const repository = environment.REPOSITORY ?? '';
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error('REPOSITORY must name an owner and repository');
  }
  if (event === 'pull_request' || (event === 'workflow_dispatch' && environment.PUBLISH !== 'true')) {
    return { tag: '', publish: false, build: true };
  }
  if (!['release', 'workflow_run', 'workflow_dispatch'].includes(event)) {
    throw new Error('Unsupported package release event');
  }
  if (event === 'workflow_dispatch' && environment.REFERENCE !== 'refs/heads/main') {
    throw new Error('Package publication dispatch requires main');
  }
  if (event === 'workflow_run' && (environment.RUN_BRANCH !== 'main'
    || environment.RUN_REPOSITORY !== repository
    || ['cancelled', 'skipped'].includes(environment.RUN_CONCLUSION))) {
    return { tag: '', publish: false, build: false };
  }
  if (!qualifiesCompletedRun(environment, readGithub)) return { tag: '', publish: false, build: false };
  const requested = event === 'release' ? environment.RELEASE_TAG : environment.INPUT_TAG;
  let releases;
  if (event !== 'workflow_run' && requested) {
    if (!RELEASE_TAG.test(requested)) throw new Error('Release tag must be v<major>.<minor>.<patch>');
    releases = [readGithub('repos/' + repository + '/releases/tags/' + requested)];
  } else {
    releases = packageReleaseCandidates(repository, readGithub);
  }
  const head = environment.RUN_HEAD ?? '';
  if (event === 'workflow_run' && !COMMIT_IDENTIFIER.test(head)) {
    throw new Error('CI completion must identify a full commit');
  }
  for (const release of releases) {
    if (release.draft || release.prerelease || !RELEASE_TAG.test(release.tag_name)) continue;
    if (event === 'workflow_run') {
      const commit = readGithub('repos/' + repository + '/commits/' + release.tag_name);
      if (commit.sha !== head && commit.parents?.[0]?.sha !== head) continue;
    }
    return { tag: release.tag_name, publish: true, build: true };
  }
  if (event === 'workflow_run') return { tag: '', publish: false, build: false };
  throw new Error('No published stable release exists for package publication');
}

/** The production reader fixes the official API host and per-response bounds. */
export function productionGithubJson(endpoint) {
  return readGithubJson(endpoint, {hostname: 'github.com', timeout: 10000, maxBuffer: 1024 * 1024});
}

/** Production entrypoints reject nonproduction run events before selecting release source. */
export function productionPackageObserver(environment, readGithub = productionGithubJson) {
  const repository = environment.REPOSITORY;
  if (typeof repository !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error('Production package observer requires a repository identity');
  }
  const prefix = 'repos/' + repository + '/';
  const runEndpoint = prefix + 'actions/runs/' + environment.RUN_ID;
  const deadline = Date.now() + 90000;
  let calls = 0, total = 0;
  function publishedRelease(release, requestedTag) {
    if (!release || typeof release !== 'object' || Array.isArray(release)
      || typeof release.draft !== 'boolean' || typeof release.prerelease !== 'boolean') {
      throw new Error('Selected release lacks exact published metadata booleans');
    }
    if (requestedTag !== undefined && (
      !/^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(requestedTag)
      || release.tag_name !== requestedTag)) {
      throw new Error('Requested release tag does not match published metadata');
    }
    if (release.draft || release.prerelease || !RELEASE_TAG.test(release.tag_name ?? '')) return;
    if (!/^v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.test(release.tag_name)
      || !Number.isSafeInteger(release.id) || release.id <= 0
      || release.url !== 'https://api.github.com/' + prefix + 'releases/' + release.id
      || typeof release.published_at !== 'string'
      || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(release.published_at)
      || !Number.isFinite(Date.parse(release.published_at))
      || Date.parse(release.published_at) > Date.now()
      || new Date(release.published_at).toISOString() !== release.published_at.replace(/Z$/,
        release.published_at.includes('.') ? 'Z' : '.000Z')) {
      throw new Error('Selected stable release lacks exact published metadata');
    }
  }
  return endpoint => {
    if (typeof endpoint !== 'string' || !endpoint.startsWith(prefix)) {
      throw new Error('Foreign production metadata endpoint refused');
    }
    if (Date.now() >= deadline || ++calls > 40) throw new Error('Bounded production observation expired');
    const result = readGithub(endpoint);
    const serialized = JSON.stringify(result);
    if (typeof serialized !== 'string') {
      throw new Error('Production observation lacks published metadata JSON');
    }
    total += Buffer.byteLength(serialized);
    if (total > 8 * 1024 * 1024) throw new Error('Bounded production metadata exceeded');
    if (environment.EVENT === 'workflow_run' && endpoint === runEndpoint
      && !['push', 'workflow_dispatch'].includes(result?.event)) {
      throw new Error('Completed producer must be a supported production release event');
    }
    if (endpoint.startsWith(prefix + 'releases/tags/')) {
      const requestedTag = endpoint.slice((prefix + 'releases/tags/').length);
      publishedRelease(result, requestedTag);
    }
    else if (endpoint.startsWith(prefix + 'releases?')) {
      if (!Array.isArray(result) || result.length > 5) throw new Error('Bounded release list required');
      for (const release of result) publishedRelease(release);
    }
    return result;
  };
}

/** Structural decisions alone grant neither signer nor writer authority. */
export function resolveProductionPackageRelease(environment, readGithub = productionGithubJson) {
  return resolvePackageRelease(environment, productionPackageObserver(environment, readGithub));
}

/** Emit the resolver's decision as Actions outputs. */
export function main(environment = process.env) {
  const decision = resolveProductionPackageRelease(environment);
  const output = 'tag=' + decision.tag + '\npublish=' + decision.publish + '\nbuild=' + decision.build + '\n';
  process.stdout.write(output);
  if (environment.GITHUB_OUTPUT) appendFileSync(environment.GITHUB_OUTPUT, output);
  if (!decision.build && environment.GITHUB_STEP_SUMMARY) {
    appendFileSync(environment.GITHUB_STEP_SUMMARY,
      'Package build and publication skipped. This run selected no eligible published release.\n');
  }
  return decision;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();

/** Bind a completed workflow event to authenticated run and workflow metadata. */
export function qualifiesCompletedRun(environment, readGithub = githubJson) {
  if (environment.EVENT !== 'workflow_run') return true;
  const repository = environment.REPOSITORY;
  if (typeof repository !== 'string' || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)
    || environment.RUN_BRANCH !== 'main' || environment.RUN_REPOSITORY !== repository
    || ['cancelled', 'skipped'].includes(environment.RUN_CONCLUSION)) return false;
  const head = environment.RUN_HEAD ?? '';
  if (!COMMIT_IDENTIFIER.test(head)) throw new Error('CI completion must identify a full commit');
  const identifiers = ['RUN_ID', 'RUN_ATTEMPT', 'RUN_WORKFLOW_ID'];
  for (const name of identifiers) {
    const value = environment[name];
    if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value)
      || !Number.isSafeInteger(Number(value))) return false;
  }
  const run = readGithub('repos/' + repository + '/actions/runs/' + environment.RUN_ID);
  const workflow = readGithub('repos/' + repository + '/actions/workflows/release.yml');
  const conclusions = new Set(['success', 'failure', 'neutral', 'timed_out', 'action_required', 'stale']);
  return run?.id === Number(environment.RUN_ID)
    && run.run_attempt === Number(environment.RUN_ATTEMPT)
    && run.status === 'completed'
    && conclusions.has(run.conclusion)
    && run.conclusion === environment.RUN_CONCLUSION
    && run.head_sha === head
    && run.head_branch === 'main'
    && environment.RUN_BRANCH === 'main'
    && run.repository?.full_name === repository
    && run.head_repository?.full_name === repository
    && environment.RUN_REPOSITORY === repository
    && Number.isSafeInteger(workflow?.id)
    && workflow.id === Number(environment.RUN_WORKFLOW_ID)
    && run.workflow_id === workflow.id
    && workflow.path === '.github/workflows/release.yml'
    && run.path?.split('@')[0] === workflow.path;
}
