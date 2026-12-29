import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import YAML from 'yaml';
const read=()=>YAML.parse(fs.readFileSync(new URL('../../../.github/workflows/release-staged.yml',import.meta.url),'utf8'));
function validate(doc){
  assert.deepEqual(doc.permissions,{contents:'read'});
  assert.equal(Object.keys(doc.jobs).length,16);
  for(const [id,job] of Object.entries(doc.jobs)){
    const stage=id.replace(/^(auto|manual)_/,'');
    assert.match(id,/^(auto|manual)_/);
    const required=stage==='prepare-source'?{contents:'write',actions:'read'}:stage==='create-release'?{contents:'write'}:stage==='publish-verify-images'?{contents:'read',packages:'write'}:stage==='publish-crate'?{contents:'read','id-token':'write'}:undefined;
    assert.deepEqual(job.permissions,required,id);
    assert.equal(job.concurrency,undefined,'caller holds writer lease');
    const commands=job.steps.map(x=>x.run??'').join('\n');
    if(stage==='prepare-source')assert.match(commands,/version-and-commit|version_and_commit/);
    if(stage==='publish-verify-images')assert.match(commands,/release-image-factory/);
    if(stage==='create-release')assert.match(commands,/bash scripts\/invoke-create-github-release\.sh/);
    if(stage==='publish-crate')assert.ok(job.steps.some(x=>x.env?.CARGO_TOKEN),'crate credentials remain independent');
  }
}
test('staged releases grant only operation-bound GitHub token rights',()=>validate(read()));
for(const mode of ['auto','manual'])for(const stage of ['prepare-source','compile-release','verify-package','publish-crate','registry-availability','published-crate-smoke','publish-verify-images','create-release'])test(`${mode} ${stage} rejects missing or excess authority`,()=>{const doc=read();doc.jobs[mode+'_'+stage].permissions={contents:'write',packages:'write',actions:'write'};assert.throws(()=>validate(doc));});
test('top-level write authority refuses',()=>{const doc=read();doc.permissions.contents='write';assert.throws(()=>validate(doc));});

for(const mode of ['auto','manual'])for(const stage of ['prepare-source','publish-crate','publish-verify-images','create-release'])test(`${mode} ${stage} missing necessary authority refuses`,()=>{const doc=read();delete doc.jobs[mode+'_'+stage].permissions;assert.throws(()=>validate(doc));});

for(const mode of ['auto','manual'])test(`${mode} prepare source missing Actions read refuses`,()=>{const doc=read();delete doc.jobs[mode+'_prepare-source'].permissions.actions;assert.throws(()=>validate(doc));});

for (const mode of ['auto', 'manual']) {
  test(`${mode} publishes with OIDC first and can fall back only when the exchange yields no usable token`, t => {
    const workflow = read();
    const { steps, outputs } = workflow.jobs[`${mode}_publish-crate`];
    const publishIndex = steps.findIndex(step => step.id === 'publish-crate');
    const publish = steps[publishIndex];
    const auth = steps[publishIndex - 1];
    assert.equal(auth.id, 'crates-io-auth');
    assert.match(auth.uses, /^rust-lang\/crates-io-auth-action@[0-9a-f]{40}$/u);
    const [action, commit] = auth.uses.split('@');
    const snapshot = fs.readFileSync(new URL('../../../data/meta/dependency-registry-snapshot.lino', import.meta.url), 'utf8');
    const release = snapshot.split('registry_entry ').find(entry => entry.startsWith('github_action/' + action + '\n'));
    assert.ok(release?.includes('release-commit "' + commit + '"'), 'offline gate must verify the pinned action');
    const tag = release.match(/latest "([^"]+)"/u)[1];
    assert.ok(release.includes('tag-source-url "https://api.github.com/repos/' + action + '/git/ref/tags/' + tag + '"'));
    assert.equal(auth.if, publish.if);
    assert.equal(auth['continue-on-error'], true);
    assert.equal(publish['continue-on-error'], undefined);
    assert.equal(steps[publishIndex - 2].run, 'node _protocol/scripts/release-stage-transfer.mjs import package');

    const token = "steps.crates-io-auth.outcome == 'success' && steps.crates-io-auth.outputs.token";
    assert.deepEqual(publish.env, {
      CARGO_REGISTRY_TOKEN: '${{ ' + token + " || '' }}",
      CARGO_TOKEN: '${{ !(' + token + ") && secrets.CARGO_TOKEN || '' }}",
    });
    assert.equal(outputs['publish-crate__publish_result'], '${{ steps.publish-crate.outputs.publish_result }}');
    for (const [id, job] of Object.entries(workflow.jobs)) {
      if (id.endsWith('_publish-crate')) continue;
      assert.ok(job.steps.every(step => !step.uses?.startsWith('rust-lang/crates-io-auth-action@')));
      assert.ok(job.steps.every(step => !step.env?.CARGO_TOKEN && !step.env?.CARGO_REGISTRY_TOKEN));
    }

    const directory = fs.mkdtempSync(join(tmpdir(), 'crate-publish-auth-'));
    t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
    const invocation = join(directory, 'invocation');
    fs.writeFileSync(join(directory, 'rust-script'), [
      '#!/usr/bin/env bash',
      'printf "%s\\n" "$@" "${CARGO_REGISTRY_TOKEN:-}" "${CARGO_TOKEN:-}" > "$INVOCATION"',
      'exit "$PUBLISH_EXIT"',
      '',
    ].join('\n'), { mode: 0o700 });

    function run(oidc, fallback, publishExit = '0') {
      fs.rmSync(invocation, { force: true });
      const result = spawnSync('bash', ['-e', '-c', publish.run], {
        encoding: 'utf8',
        env: {
          PATH: directory + ':' + process.env.PATH,
          CARGO_REGISTRY_TOKEN: oidc,
          CARGO_TOKEN: fallback,
          INVOCATION: invocation,
          PUBLISH_EXIT: publishExit,
        },
      });
      assert.ifError(result.error);
      return result;
    }
    function assertInvocation(oidc, fallback) {
      assert.deepEqual(fs.readFileSync(invocation, 'utf8').split('\n'), [
        'scripts/publish-crate.rs', '--verified-build', 'true', oidc, fallback, '',
      ]);
    }

    let result = run('fixture-oidc', '');
    assert.equal(result.status, 0);
    assert.match(result.stdout, /with trusted publishing/u);
    assertInvocation('fixture-oidc', '');
    result = run('', 'fixture-fallback');
    assert.equal(result.status, 0);
    assert.match(result.stdout, /Using the CARGO_TOKEN fallback/u);
    assertInvocation('', 'fixture-fallback');
    result = run('', '');
    assert.equal(result.status, 1);
    assert.match(result.stdout, /Check the trusted publisher for release\.yml/u);
    assert.equal(fs.existsSync(invocation), false);
    result = run('fixture-oidc', '', '9');
    assert.equal(result.status, 9);
    assertInvocation('fixture-oidc', '');
  });
}
