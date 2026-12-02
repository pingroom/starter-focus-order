import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateInput, sequentialOrder, auditFocus, focusPlan, requestFor, POLICY_HASH, hash } from '../src/model.js';
import { parseStrictJson, assertJson, cloneJson } from '../src/json.js';
import { CONFIG, id } from '../src/mock.js';
const example = JSON.parse(await readFile(new URL('../examples/focus.json', import.meta.url), 'utf8'));
const input = () => structuredClone(example);
const codes = result => result.diagnostics.map(d => d.code);
const element = (id, treeOrder, tabIndex, sequentialEligible = true) => ({ id, label: id, treeOrder, tabIndex, programmaticEligible: true, sequentialEligible });

test('programmatic initial heading is valid while absent from the tab sequence', () => {
  const result = auditFocus(input(), 'dialog');
  assert.equal(result.status, 'matched'); assert.deepEqual(result.boundaryOrder, ['email', 'confirm', 'cancel']);
  assert.deepEqual(result.initialFocus, { elementId: 'heading', insideBoundary: true, programmaticEligible: true, inSequentialOrder: false });
  assert.deepEqual(result.navigationPlan, { initialTargetId: 'heading', sequentialOrder: ['email', 'confirm', 'cancel'] });
  assert.equal(result.browserVerified, false); assert.equal(result.accessibilityCertified, false); assert.equal(result.domChanged, false);
});
test('positive values precede zero/null and ties use explicit tree order', () => {
  const elements = [element('null', 2, null), element('zero', 1, 0), element('late', 9, 2), element('tie', 3, 2), element('first', 8, 1), element('negative', 0, -1, false), element('skipped', 10, 3, false)];
  assert.deepEqual(sequentialOrder(elements), ['first', 'tie', 'late', 'zero', 'null']);
  const f = input(); f.elements = elements; f.contexts = [{ id: 'all', label: 'All elements', reference: 'Test scope', memberIds: elements.map(e => e.id), initialTargetId: 'negative', expectedTabOrder: ['first', 'tie', 'late', 'zero', 'null'] }];
  const result = auditFocus(f, 'all'); assert.equal(result.status, 'matched');
  assert.deepEqual(result.tiedPositiveIndices, [{ tabIndex: 2, elementIds: ['tie', 'late'] }]);
  assert.deepEqual(result.positiveTabIndices.map(e => e.id), ['first', 'tie', 'late']);
});
test('outside sequential candidates fail without silently changing their eligibility', () => {
  const f = input(), before = structuredClone(f); const result = auditFocus(f, 'narrow');
  assert.equal(result.status, 'failed'); assert.deepEqual(result.outsideSequential, ['cancel']);
  assert.ok(codes(result).includes('outside_sequential_candidates')); assert.equal(result.navigationPlan, null); assert.deepEqual(f, before);
  assert.deepEqual(result.declaredDocumentOrder, ['email', 'confirm', 'cancel']);
});
test('author order mismatch is distinct from the derived declared sequence', () => {
  const result = auditFocus(input(), 'reversed');
  assert.deepEqual(result.expectedOrderComparison.differences, [{ index: 1, expectedId: 'cancel', actualId: 'confirm' }, { index: 2, expectedId: 'confirm', actualId: 'cancel' }]);
  assert.deepEqual(result.diagnostics, [{ code: 'expected_order_mismatch', source: 'author_expected_order', positions: result.expectedOrderComparison.differences }]);
});
test('missing, unexpected and out-of-boundary expectations preserve exact evidence', () => {
  const f = input(); f.contexts[0].expectedTabOrder = ['heading', 'background', 'email'];
  const result = auditFocus(f, 'dialog');
  assert.deepEqual(result.expectedOrderComparison.missing, ['heading', 'background']);
  assert.deepEqual(result.expectedOrderComparison.unexpected, ['confirm', 'cancel']);
  assert.ok(codes(result).includes('expected_target_outside_boundary')); assert.equal(result.navigationPlan, null);
});
test('null, outside or nonprogrammatic initial target fails separately from tab order', () => {
  for (const target of [null, 'background']) {
    const f = input(); f.contexts[0].initialTargetId = target; const result = auditFocus(f, 'dialog');
    assert.equal(result.status, 'failed'); assert.equal(result.navigationPlan, null);
    if (target === null) assert.ok(codes(result).includes('missing_initial_target'));
    else { assert.ok(codes(result).includes('initial_target_outside_boundary')); assert.ok(codes(result).includes('initial_target_not_programmatic')); }
  }
});
test('empty snapshot/expected sequence is representable but fails the boundary audit', () => {
  const f = input(); f.elements = []; f.contexts = [{ id: 'empty', label: 'Empty boundary', reference: 'Empty fixture', memberIds: [], initialTargetId: null, expectedTabOrder: [] }];
  const result = auditFocus(f, 'empty'); assert.equal(result.status, 'failed');
  assert.deepEqual(codes(result), ['no_sequential_targets', 'missing_initial_target']); assert.equal(result.navigationPlan, null);
});
test('Unknown or missing context withholds analysis; unknown IDs cannot bypass choice', () => {
  assert.deepEqual(focusPlan(input(), 'unknown'), { status: 'unknown', analysis: null });
  assert.deepEqual(focusPlan(input(), null), { status: 'incomplete', analysis: null });
  assert.throws(() => focusPlan(input(), 'other')); assert.throws(() => auditFocus(input(), 'other'));
});
test('logical order is stable under roster/context/member reordering and does not mutate input', () => {
  const f = input(), result = auditFocus(f, 'dialog'); f.elements.reverse(); f.contexts.reverse(); f.contexts.forEach(c => c.memberIds.reverse());
  assert.deepEqual(auditFocus(f, 'dialog'), result); assert.equal(hash(validateInput(f)), result.sourceHash);
});
test('contradictory eligibility, duplicate positions, unsupported scopes and broken references fail', () => {
  for (const mutate of [f => { f.elements[2].programmaticEligible = false; }, f => { f.elements[2].tabIndex = -1; }, f => { f.elements[1].treeOrder = 0; }, f => { f.elements[1].id = 'background'; }, f => { f.snapshot.scope = 'shadow-root'; }, f => { f.contexts[0].memberIds.push('missing'); }, f => { f.contexts[0].expectedTabOrder.push('email'); }, f => { f.contexts[0].initialTargetId = 'missing'; }, f => { f.contexts[0].memberIds.push('email'); }]) {
    const f = input(); mutate(f); assert.throws(() => validateInput(f));
  }
});
test('integer bounds and strict field contracts reject coercion, sparse and oversized inputs', () => {
  for (const value of [-32769, 32768, 0.5, -0, '0', undefined, NaN, Infinity]) { const f = input(); f.elements[2].tabIndex = value; assert.throws(() => validateInput(f)); }
  for (const value of [-32768, 32767]) { const f = input(); f.elements[1].tabIndex = value; assert.doesNotThrow(() => validateInput(f)); }
  for (const mutate of [f => { f.elements.push(...Array.from({ length: 129 }, (_, i) => element(`x-${i}`, i + 100, 0))); }, f => { delete f.elements[0]; }, f => { f.elements[0].extra = 1; }, f => { f.title = 'bad\n'; }, f => { f.elements[0].label = '\ud800'; }, f => { f.contexts[0].id = 'unknown'; }, f => { f.elements[0].treeOrder = 1000001; }]) {
    const f = input(); mutate(f); assert.throws(() => validateInput(f));
  }
});
test('maximum 128-element roster preserves every declared identity', () => {
  const f = input(); f.elements = Array.from({ length: 128 }, (_, i) => element(`e-${i}`, 1000000 - i, i % 3 === 0 ? 32767 : 0));
  f.contexts = [{ id: 'all', label: 'All', reference: 'Maximum fixture', memberIds: f.elements.map(e => e.id), initialTargetId: 'e-127', expectedTabOrder: sequentialOrder(f.elements) }];
  const result = auditFocus(f, 'all'); assert.equal(result.status, 'matched'); assert.equal(result.boundaryOrder.length, 128); assert.equal(new Set(result.boundaryOrder).size, 128);
});
test('Question carries bounded context metadata and hashes, not element labels or sequence', () => {
  const f = input(), request = requestFor(f, CONFIG, 'context', id(1));
  assert.ok(request.prompt.length <= 500); assert.equal(request.options.length, 4); assert.equal(request.data.policy_hash, POLICY_HASH);
  assert.ok(!request.prompt.includes('Email address')); assert.ok(!JSON.stringify(request).includes('programmaticEligible'));
  assert.equal(request.target_user_id, CONFIG.participant.id); assert.equal(request.responder_scope, 'direct'); assert.equal(request.ttl, 900);
});
test('700 independent seeded bucket/scan order oracles agree without using production sort', () => {
  let seed = 83021; const random = max => { seed = (1664525 * seed + 1013904223) >>> 0; return seed % max; };
  for (let run = 0; run < 700; run++) {
    const elements = Array.from({ length: random(33) }, (_, i) => { const tabIndex = [null, -3, -1, 0, 1, 2, 7, 32767][random(8)]; return element(`e-${i}`, (32 - i) * 3, tabIndex, !(tabIndex < 0) && random(3) !== 0); });
    const tree = [...elements].reverse(), order = [];
    for (const value of [1, 2, 7, 32767]) for (const e of tree) if (e.sequentialEligible && e.tabIndex === value) order.push(e.id);
    for (const e of tree) if (e.sequentialEligible && (e.tabIndex === 0 || e.tabIndex === null)) order.push(e.id);
    assert.deepEqual(sequentialOrder(elements), order, `seeded run ${run}`);
  }
});
test('raw duplicate keys, escaped duplicate names and unsafe integer tokens fail before coercion', () => {
  for (const text of ['{"tabIndex":0,"tabIndex":-1}', '{"x":{"sequentialEligible":true,"sequential\\u0045ligible":false}}', '{"n":9007199254740993}', '{"n":-9007199254740993}', '{"n":-0}', '{"n":1.0}', '{"n":1e1}', '{"n":01}', '{"x":1} trailing', '{"s":"\\ud800"}']) assert.throws(() => parseStrictJson(text));
  assert.deepEqual(cloneJson(parseStrictJson('{"n":9007199254740991,"a":[null,true,-32768]}')), { n: Number.MAX_SAFE_INTEGER, a: [null, true, -32768] });
});
test('model boundaries reject accessors without executing them and non-JSON trees', () => {
  let calls = 0; const f = input(); Object.defineProperty(f.elements[0], 'label', { enumerable: true, get() { calls++; return 'secret'; } });
  assert.throws(() => validateInput(f)); assert.throws(() => sequentialOrder(f.elements)); assert.equal(calls, 0);
  for (const mutate of [f => { f.extra = f; }, f => { f.elements[0].extra = new Date(); }, f => { f.elements[0].extra = 1n; }, f => { f.elements[0][Symbol('extra')] = true; }, f => { Object.defineProperty(f.elements[0], 'hidden', { value: 1 }); }]) { const value = input(); mutate(value); assert.throws(() => validateInput(value)); }
  assert.throws(() => assertJson(Array(1))); assert.throws(() => parseStrictJson('['.repeat(26) + '0' + ']'.repeat(26)));
});
