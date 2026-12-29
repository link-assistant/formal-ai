import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {measurePlannerRouteArms, rustFunctionBody} from '../../scripts/lib/planner-route-measurement.mjs';

const before = '33bac27018f08e171424321344b930cdbfe29bfb';
const planner = 'rust/src/agentic_coding/planner.rs';
const oldSource = path => execFileSync('git', ['show', `${before}:${path}`], {encoding: 'utf8'});
const currentSource = path => readFileSync(path, 'utf8');

test('measure both planner functions and enforce the reviewed ceiling', () => {
  const beforeCount = measurePlannerRouteArms(oldSource);
  const afterCount = measurePlannerRouteArms(currentSource);
  const ledger = currentSource('data/meta/capability-routing-ratchet.lino');
  const ceiling = Number(ledger.match(/measure planner-route-arms\n    value (\d+)/u)?.[1]);
  assert.equal(beforeCount, 61);
  assert.equal(afterCount, 50);
  assert.equal(afterCount, ceiling);
});

test('all twelve existing recipe predicates and steps retain their order', () => {
  const oldPlanner = rustFunctionBody(oldSource(planner), 'fn plan_settled_routes(');
  const oldRecipes = [...oldPlanner.matchAll(/if (\w+::is_\w+_task)\(task\) \{\n        return Some\((plan_\w+_step)\(/gu)]
    .map(([, predicate, step]) => [predicate, step]);
  const recipes = currentSource('rust/src/agentic_coding/document_recipe.rs')
    .split('const SELF_REFERENTIAL_RECIPES:')[1].split('];')[0];
  const table = [...recipes.matchAll(/(\w+::is_\w+_task),[\s\S]*?(plan_\w+_step)/gu)]
    .map(([, predicate, step]) => [predicate, step]);
  assert.equal(table.length, 12);
  const first = oldRecipes.findIndex(([predicate]) => predicate === table[0][0]);
  assert.ok(first >= 0);
  assert.deepEqual(table, oldRecipes.slice(first, first + table.length));
});
