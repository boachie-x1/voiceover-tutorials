import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PLAN_TEMPLATE, envNames, validatePlan, validateStep, withEnv } from '../src/plan.mjs';

const ok = (lines, extra = {}) => ({ title: 'T', lines, ...extra });

test('the template and the demo plan are valid', () => {
  assert.deepEqual(validatePlan(PLAN_TEMPLATE), []);
  assert.deepEqual(validatePlan(JSON.parse(readFileSync(new URL('../examples/demo/plan.json', import.meta.url), 'utf8'))), []);
});

test('required fields and duplicate ids are reported', () => {
  const p = validatePlan({ lines: [{ id: 'a', text: 'x' }, { id: 'A', text: '' }, { id: '../etc', text: 'y' }] });
  assert.ok(p.some((m) => m.includes('"title" is required')));
  assert.ok(p.some((m) => m.includes('used twice')));
  assert.ok(p.some((m) => m.includes('"text"')));
  assert.ok(p.some((m) => m.includes('"id" must be')), 'ids that could escape a folder are refused');
});

test('brand colour must be a plain hex colour (it is placed into CSS and scripts)', () => {
  assert.deepEqual(validatePlan(ok([{ id: 'a', text: 'x' }], { brand: { color: '#12abEF' } })), []);
  for (const bad of ['red', '#fff', "#123456';alert(1)//", 'url(x)']) {
    assert.ok(validatePlan(ok([{ id: 'a', text: 'x' }], { brand: { color: bad } })).length, bad);
  }
});

test('unknown fields, odd viewports and card steps are refused', () => {
  assert.ok(validatePlan(ok([{ id: 'a', text: 'x', speech: 'y' }]))[0].includes('unknown field'));
  assert.ok(validatePlan(ok([{ id: 'a', text: 'x' }], { viewport: { width: 1919, height: 1080 } })).length);
  assert.ok(validatePlan(ok([{ id: 'a', text: 'x', card: 'title', steps: [{ wait: 10 }] }])).some((m) => m.includes('card line cannot')));
});

test('steps: one action each, known parameters, sane values', () => {
  assert.deepEqual(validateStep({ click: '#save' }), []);
  assert.deepEqual(validateStep({ click: { text: 'Save', in: 'button', within: 'dialog[open]' } }), []);
  assert.deepEqual(validateStep({ fill: '#email', text: 'a@b.c', delay: 40 }), []);
  assert.deepEqual(validateStep({ goto: '${env:APP_URL}' }), []);
  assert.ok(validateStep({ click: '#a', hover: '#b' }).length, 'two actions');
  assert.ok(validateStep({ eval: 'alert(1)' }).length, 'no arbitrary script');
  assert.ok(validateStep({ goto: 'javascript:alert(1)' }).length);
  assert.ok(validateStep({ fill: '#a' }).length, 'fill needs text');
  assert.ok(validateStep({ click: { text: 'x', onclick: 'y' } }).length);
  assert.ok(validateStep({ wait: 999999 }).length);
  assert.ok(validateStep({ click: '#a', at: 'right' }).length);
  assert.deepEqual(validateStep({ key: 'ArrowRight', times: 2 }), []);
  assert.ok(validateStep({ key: 'F13' }).length, 'unknown keys are caught before filming');
});

test('environment variables fill secrets in, and missing ones are named', () => {
  process.env.VO_TEST_SECRET = 's3cret';
  assert.equal(withEnv('pw: ${env:VO_TEST_SECRET}'), 'pw: s3cret');
  assert.throws(() => withEnv('${env:VO_DEFINITELY_UNSET}'), /VO_DEFINITELY_UNSET/);
  const plan = { lines: [{ steps: [{ fill: '#p', text: '${env:A_ONE}' }], before: [{ goto: '${env:B_TWO}/x' }] }] };
  assert.deepEqual(envNames(plan).sort(), ['A_ONE', 'B_TWO']);
});
