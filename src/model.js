import { assertJson } from './json.js';
import { createHash } from 'node:crypto';

export const TTL = 900;
export const CLOCK_SKEW_MS = 60000;
export const TOKEN = /^[^\s\x00-\x1f\x7f]{1,8192}(?![\s\S])/;
export const ROOM = /^[A-Z0-9]{12}$(?![\s\S])/;
export const isId = (value) => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$(?![\s\S])/.test(value);
const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, expected) => {
  if (!record(value)) return false;
  const actual = Object.keys(value).sort(), wanted = [...expected].sort();
  return actual.length === wanted.length && actual.every((key, index) => key === wanted[index]);
};
const word = (value) => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,39}$(?![\s\S])/.test(value);
const line = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && value.isWellFormed()
  && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) && value.trim() === value;
const canonical = (value) => Array.isArray(value) ? value.map(canonical) : record(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])])) : value;
export const hash = (value) => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

export function iso(raw) {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$(?![\s\S])/.test(raw)) throw new Error('Expected a UTC timestamp.');
  const time = Date.parse(raw);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 19) !== raw.slice(0, 19)) throw new Error('Invalid UTC timestamp.');
  return new Date(time).toISOString();
}



export const LIMITS = Object.freeze({ elements: 128, contexts: 3, inputBytes: 65536, tabIndexMin: -32768, tabIndexMax: 32767 });
export const POLICY = Object.freeze({ name: 'declared-single-scope-focus-v1', bounds: LIMITS,
  ordering: 'declared sequentially eligible elements: positive tabindex ascending then zero/null; ties and zero/null use explicit treeOrder',
  eligibility: 'supplied effective eligibility is authoritative; sequential requires programmatic eligibility and nonnegative/null tabindex',
  boundary: 'selected context memberIds declare the intended active boundary; outside sequential candidates are diagnosed, never made inert',
  expected: 'expectedTabOrder is author policy, compared separately with the derived in-boundary order',
  initial: 'initial target must be inside the boundary and programmatically eligible; it need not be in the tab sequence',
  failure: 'any error withholds navigationPlan; full diagnostics remain exportable',
  excluded: 'DOM/CSS parsing, inherited eligibility, nested scopes, Shadow DOM, frames, popovers, radio-group rules, focus traps, browser interaction and accessibility certification' });
export const POLICY_HASH = hash(POLICY);
const dense = value => Array.isArray(value) && Array.from({ length: value.length }, (_, i) => Object.hasOwn(value, i)).every(Boolean);
const integer = (value, min, max) => Number.isSafeInteger(value) && !Object.is(value, -0) && value >= min && value <= max;
const reserved = ['unknown', 'constructor', 'prototype', '__proto__'];
const identifier = (value, max) => word(value) && value.length <= max && !reserved.includes(value);
const ascii = (a, b) => a < b ? -1 : a > b ? 1 : 0;
function validateElements(elements) {
  assertJson(elements);
  if (!dense(elements) || elements.length > LIMITS.elements) throw new Error('Supply zero to 128 declared elements.');
  const ids = new Set(), positions = new Set();
  return elements.map(element => {
    if (!keys(element, ['id', 'label', 'treeOrder', 'programmaticEligible', 'sequentialEligible', 'tabIndex'])
      || !identifier(element.id, 24) || ids.has(element.id) || !line(element.label, 60)
      || !integer(element.treeOrder, 0, 1000000) || positions.has(element.treeOrder)
      || typeof element.programmaticEligible !== 'boolean' || typeof element.sequentialEligible !== 'boolean'
      || element.tabIndex !== null && !integer(element.tabIndex, LIMITS.tabIndexMin, LIMITS.tabIndexMax)) throw new Error('Elements need unique IDs/tree positions, labels, explicit eligibility and bounded integer/null tabindex.');
    if (element.sequentialEligible && (!element.programmaticEligible || element.tabIndex !== null && element.tabIndex < 0)) throw new Error('Sequential eligibility contradicts programmatic eligibility or negative tabindex.');
    ids.add(element.id); positions.add(element.treeOrder); return { ...element };
  }).sort((a, b) => a.treeOrder - b.treeOrder);
}
const promptFor = input => `${input.title}\n${input.context}\nWhich documented focus context is active for ${input.auditId}?\n${input.contexts.map(c => `${c.label}: ${c.reference}`).join('\n')}\nUnknown if unverified. Element details stay local. Snapshot ${hash(input).slice(0, 12)}.`;
export function validateInput(input) {
  assertJson(input);
  if (!keys(input, ['auditId', 'title', 'context', 'snapshot', 'elements', 'contexts']) || !identifier(input.auditId, 40)
    || !line(input.title, 40) || !line(input.context, 80)
    || !keys(input.snapshot, ['reference', 'scope']) || !line(input.snapshot.reference, 120) || input.snapshot.scope !== 'single-document'
    || !dense(input.contexts) || input.contexts.length < 1 || input.contexts.length > LIMITS.contexts) throw new Error('Supply audit metadata, a referenced single-document snapshot and one to 3 documented contexts.');
  const elements = validateElements(input.elements), elementIds = new Set(elements.map(e => e.id));
  const contextIds = new Set(), labels = new Set();
  const idList = value => dense(value) && value.length <= LIMITS.elements && value.every(id => typeof id === 'string' && elementIds.has(id)) && new Set(value).size === value.length;
  const contexts = input.contexts.map(context => {
    if (!keys(context, ['id', 'label', 'reference', 'memberIds', 'initialTargetId', 'expectedTabOrder'])
      || !identifier(context.id, 12) || contextIds.has(context.id) || !line(context.label, 24)
      || context.label.toLowerCase() === 'unknown' || labels.has(context.label.toLowerCase()) || !line(context.reference, 40)
      || !idList(context.memberIds) || !idList(context.expectedTabOrder)
      || context.initialTargetId !== null && !elementIds.has(context.initialTargetId)) throw new Error('Contexts require distinct IDs/labels, a reference, unique known members/expected targets and a known or null initial target.');
    contextIds.add(context.id); labels.add(context.label.toLowerCase());
    return { ...context, memberIds: [...context.memberIds].sort(ascii), expectedTabOrder: [...context.expectedTabOrder] };
  }).sort((a, b) => ascii(a.id, b.id));
  const result = { auditId: input.auditId, title: input.title, context: input.context, snapshot: { ...input.snapshot }, elements, contexts };
  if (Buffer.byteLength(JSON.stringify(result)) > LIMITS.inputBytes) throw new Error('Focus input exceeds 64 KiB.');
  if (promptFor(result).length > 500) throw new Error('Focus Question exceeds 500 UTF-16 units; shorten metadata or references.');
  return result;
}
export function sequentialOrder(rawElements) {
  const elements = validateElements(rawElements);
  return elements.filter(e => e.sequentialEligible).sort((a, b) => {
    const aPositive = a.tabIndex !== null && a.tabIndex > 0, bPositive = b.tabIndex !== null && b.tabIndex > 0;
    if (aPositive !== bPositive) return aPositive ? -1 : 1;
    if (aPositive && a.tabIndex !== b.tabIndex) return a.tabIndex - b.tabIndex;
    return a.treeOrder - b.treeOrder;
  }).map(e => e.id);
}
export function validateConfig(config) {
  assertJson(config);
  if (!keys(config, ['participant']) || !keys(config.participant, ['id', 'label']) || !isId(config.participant.id) || !line(config.participant.label, 60)) throw new Error('Config requires an exact UI owner UUID and label.');
  return structuredClone(config);
}
export const itemsFor = input => { validateInput(input); return [{ id: 'context' }]; };
export function requestFor(input, config, itemId, attemptId) {
  input = validateInput(input); config = validateConfig(config);
  if (itemId !== 'context' || !isId(attemptId)) throw new Error('Invalid context selection or attempt.');
  const key = `focus-${attemptId}`;
  return { prompt: promptFor(input), context: `To ${config.participant.id}`,
    options: [...input.contexts.map(context => ({ value: context.id, label: context.label, style: 'default' })), { value: 'unknown', label: 'Unknown', style: 'default' }],
    responder_scope: 'direct', target_user_id: config.participant.id, ttl: TTL, correlation_id: key,
    data: { input_hash: hash(input), snapshot_hash: hash(input.snapshot), elements_hash: hash(input.elements), contexts_hash: hash(input.contexts), policy_hash: POLICY_HASH, item_id: itemId, attempt_id: attemptId }, idempotencyKey: key };
}
export function previewInput(rawInput, config) {
  const input = validateInput(rawInput), request = requestFor(input, config, 'context', '01990000-0000-7000-8000-000000000001');
  const { correlation_id, idempotencyKey, data, ...question } = request;
  return { source: input, sourceHash: hash(input), policy: POLICY, policyHash: POLICY_HASH, question,
    note: 'Review the complete retained roster and documented boundary locally. Only metadata, context references and hashes are sent.' };
}
export function auditFocus(rawInput, contextId) {
  const input = validateInput(rawInput), context = input.contexts.find(c => c.id === contextId);
  if (!context) throw new Error('Choose a documented context before focus analysis.');
  const members = new Set(context.memberIds), byId = new Map(input.elements.map(e => [e.id, e]));
  const declaredDocumentOrder = sequentialOrder(input.elements);
  const boundaryOrder = declaredDocumentOrder.filter(id => members.has(id));
  const outsideSequential = declaredDocumentOrder.filter(id => !members.has(id));
  const diagnostics = [];
  if (outsideSequential.length) diagnostics.push({ code: 'outside_sequential_candidates', source: 'declared_boundary', elementIds: outsideSequential });
  if (!boundaryOrder.length) diagnostics.push({ code: 'no_sequential_targets', source: 'declared_boundary', elementIds: [] });
  const target = context.initialTargetId === null ? null : byId.get(context.initialTargetId);
  if (!target) diagnostics.push({ code: 'missing_initial_target', source: 'declared_initial_focus', elementIds: [] });
  else {
    if (!members.has(target.id)) diagnostics.push({ code: 'initial_target_outside_boundary', source: 'declared_initial_focus', elementIds: [target.id] });
    if (!target.programmaticEligible) diagnostics.push({ code: 'initial_target_not_programmatic', source: 'declared_initial_focus', elementIds: [target.id] });
  }
  const expected = new Set(context.expectedTabOrder), actual = new Set(boundaryOrder);
  const expectedOutside = context.expectedTabOrder.filter(id => !members.has(id));
  const missing = context.expectedTabOrder.filter(id => !actual.has(id));
  const unexpected = boundaryOrder.filter(id => !expected.has(id));
  if (expectedOutside.length) diagnostics.push({ code: 'expected_target_outside_boundary', source: 'author_expected_order', elementIds: expectedOutside });
  if (missing.length) diagnostics.push({ code: 'expected_targets_missing', source: 'author_expected_order', elementIds: missing });
  if (unexpected.length) diagnostics.push({ code: 'unexpected_sequential_targets', source: 'author_expected_order', elementIds: unexpected });
  const orderDifferences = [];
  for (let index = 0; index < Math.max(boundaryOrder.length, context.expectedTabOrder.length); index++) {
    const expectedId = context.expectedTabOrder[index] ?? null, actualId = boundaryOrder[index] ?? null;
    if (expectedId !== actualId) orderDifferences.push({ index, expectedId, actualId });
  }
  if (orderDifferences.length) diagnostics.push({ code: 'expected_order_mismatch', source: 'author_expected_order', positions: orderDifferences });
  const positiveTabIndices = declaredDocumentOrder.filter(id => byId.get(id).tabIndex > 0).map(id => ({ id, tabIndex: byId.get(id).tabIndex, treeOrder: byId.get(id).treeOrder }));
  const tiedPositiveIndices = [...new Set(positiveTabIndices.map(e => e.tabIndex))].map(tabIndex => ({ tabIndex, elementIds: positiveTabIndices.filter(e => e.tabIndex === tabIndex).map(e => e.id) })).filter(group => group.elementIds.length > 1);
  const initialFocus = { elementId: context.initialTargetId, insideBoundary: target ? members.has(target.id) : false,
    programmaticEligible: target?.programmaticEligible ?? false, inSequentialOrder: target ? actual.has(target.id) : false };
  const failed = diagnostics.length > 0;
  return { status: failed ? 'failed' : 'matched', context, declaredDocumentOrder, boundaryOrder, outsideSequential, initialFocus,
    positiveTabIndices, tiedPositiveIndices, expectedOrderComparison: { expected: context.expectedTabOrder, actual: boundaryOrder, missing, unexpected, differences: orderDifferences }, diagnostics,
    navigationPlan: failed ? null : { initialTargetId: target.id, sequentialOrder: boundaryOrder },
    sourceHash: hash(input), snapshotHash: hash(input.snapshot), elementsHash: hash(input.elements), policyHash: POLICY_HASH,
    scope: 'declared_single_document_snapshot', browserVerified: false, accessibilityCertified: false, domChanged: false };
}
export function focusPlan(rawInput, choice) {
  const input = validateInput(rawInput);
  if (choice !== null && choice !== 'unknown' && !input.contexts.some(context => context.id === choice)) throw new Error('Supply a documented context, Unknown or a missing choice.');
  if (choice === null || choice === 'unknown') return { status: choice === null ? 'incomplete' : 'unknown', analysis: null };
  const analysis = auditFocus(input, choice);
  return { status: analysis.status === 'failed' ? 'failed' : 'complete', analysis };
}

export function validateState(state, rawInput) {
  assertJson(state);
  const input = validateInput(rawInput);
  if (!keys(state, ['version', 'inputHash', 'config', 'room', 'credentialHash', 'startedAt', 'attempts']) || state.version !== 1
    || state.inputHash !== hash(input) || typeof state.room !== 'string' || !ROOM.test(state.room)
    || typeof state.credentialHash !== 'string' || !/^[0-9a-f]{64}$(?![\s\S])/.test(state.credentialHash)
    || !Array.isArray(state.attempts) || state.attempts.length > itemsFor(input).length || iso(state.startedAt) !== state.startedAt) throw new Error('Invalid state or changed focus order input. Restore the original input and configuration.');
  validateConfig(state.config);
  const items = itemsFor(input), ids = new Set(), questionIds = new Set(); let previous = state.startedAt, askerId;
  for (const [index, attempt] of state.attempts.entries()) {
    if (!keys(attempt, ['id', 'itemId', 'createdAt', 'request', 'questionId', 'status', 'observation']) || !isId(attempt.id) || ids.has(attempt.id)
      || attempt.itemId !== items[index].id || iso(attempt.createdAt) !== attempt.createdAt || attempt.createdAt < previous
      || hash(attempt.request) !== hash(requestFor(input, state.config, attempt.itemId, attempt.id))
      || !['creating', 'pending', 'answered', 'expired', 'cancelled', 'invalid_answer'].includes(attempt.status)) throw new Error('Invalid saved focus context selection or order.');
    ids.add(attempt.id); previous = attempt.createdAt;
    if (attempt.status === 'creating') {
      if (attempt.questionId !== null || attempt.observation !== null) throw new Error('Invalid uncertain creation state.');
    } else {
      if (!isId(attempt.questionId) || questionIds.has(attempt.questionId)) throw new Error('Invalid or repeated Question ID.');
      questionIds.add(attempt.questionId); validateObservation(attempt.observation, attempt.status, attempt.request);
      if (attempt.observation.checkedAt < attempt.createdAt) throw new Error('Observation predates its saved creation intent.');
      previous = attempt.observation.checkedAt;
      if (Date.parse(attempt.observation.createdAt) < Date.parse(attempt.createdAt) - CLOCK_SKEW_MS) throw new Error('Question predates its saved creation intent.');
      if (askerId !== undefined && attempt.observation.askerId !== askerId) throw new Error('Questions belong to different asking registrations.');
      askerId = attempt.observation.askerId;
    }
    if (['creating', 'pending'].includes(attempt.status) && index !== state.attempts.length - 1) throw new Error('Only the last confirmation may have an active Question.');
  }
  return state;
}




export function report(state, rawInput) {
  const input = validateInput(rawInput); validateState(state, input);
  const attempt = state.attempts[0], answer = attempt?.observation?.answer;
  const answers = [{ itemId: 'context', status: attempt?.status === 'creating' ? 'create_unknown' : attempt?.status ?? 'unasked',
    choice: answer?.value ?? null, label: answer?.label ?? null, questionId: attempt?.questionId ?? null, attemptId: attempt?.id ?? null,
    responderId: answer?.responderId ?? null, answeredAt: answer?.answeredAt ?? null, askerId: attempt?.observation?.askerId ?? null, observedAt: attempt?.observation?.checkedAt ?? null }];
  const calculation = focusPlan(input, answers[0].choice);
  const status = ['create_unknown', 'pending'].includes(answers[0].status) ? answers[0].status : answers[0].status === 'unasked' ? 'ready' : calculation.status;
  return { version: 1, auditId: input.auditId, sourceHash: hash(input), source: input, policy: POLICY, policyHash: POLICY_HASH,
    participant: state.config.participant, room: state.room, configHash: hash(state.config), answers, ...calculation, status };
}

function validateObservation(observation, status, request) {
  if (!keys(observation, ['createdAt', 'expiresAt', 'checkedAt', 'askerId', 'resolvedAt', 'answer']) || !isId(observation.askerId)) throw new Error('Invalid saved observation.');
  for (const key of ['createdAt', 'expiresAt', 'checkedAt']) if (iso(observation[key]) !== observation[key]) throw new Error('Invalid saved timestamp.');
  const duration = Date.parse(observation.expiresAt) - Date.parse(observation.createdAt);
  if (duration < TTL * 1000 - 1000 || duration > TTL * 1000 + 1000) throw new Error('Question lifetime differs from the saved request.');
  const latest = Date.parse(observation.checkedAt) + CLOCK_SKEW_MS;
  if (Date.parse(observation.createdAt) > latest) throw new Error('Question creation is implausibly in the future. Check the local clock.');
  if (status === 'pending') {
    if (observation.resolvedAt !== null) throw new Error('Pending Question has a resolution timestamp.');
  } else if (iso(observation.resolvedAt) !== observation.resolvedAt || observation.resolvedAt < observation.createdAt
    || Date.parse(observation.resolvedAt) > latest
    || (status === 'expired' ? observation.resolvedAt < observation.expiresAt : observation.resolvedAt > observation.expiresAt)) throw new Error('Invalid Question resolution time.');
  if (status === 'answered') {
    const answer = observation.answer;
    if (!keys(answer, ['value', 'label', 'responderId', 'answeredAt']) || answer.responderId !== request.target_user_id
      || !request.options.some((option) => option.value === answer.value && option.label === answer.label)
      || iso(answer.answeredAt) !== answer.answeredAt || answer.answeredAt !== observation.resolvedAt
      || answer.answeredAt < observation.createdAt || answer.answeredAt > observation.expiresAt) throw new Error('Invalid saved focus context selection evidence.');
  } else if (observation.answer !== null) throw new Error('Unanswered focus context selections must not contain focus context selection evidence.');
}

export function observeQuestion(q, request, questionId, room, checkedAt) {
  assertJson(q);
  if (!isId(questionId) || q?.id !== questionId || q.kind !== 'question' || (q.is_handoff !== undefined && q.is_handoff !== false)
    || q.asker?.type !== 'agent' || !isId(q.asker?.id) || q.prompt !== request.prompt || q.context !== request.context
    || q.responder_scope !== 'direct' || q.target_user_id !== request.target_user_id || q.resolution_policy !== 'first'
    || (q.results !== undefined && q.results !== null) || q.text_input !== null || q.correlation_id !== request.correlation_id || q.reply_to !== null || hash(q.data) !== hash(request.data)
    || (q.room_code ?? q.room?.code) !== room || q.room_code !== undefined && q.room_code !== room
    || q.room !== undefined && q.room?.code !== room || !['pending', 'answered', 'expired', 'cancelled'].includes(q.state)
    || !Array.isArray(q.options) || q.options.length !== request.options.length
    || Array.from(q.options).some((option, index) => option?.value !== request.options[index].value || option?.label !== request.options[index].label
      || (option?.primary !== undefined && option.primary !== false) || (option?.destructive !== undefined && option.destructive !== false))) throw new Error('Question does not match the saved configuration, room, or reviewer.');
  const observation = { createdAt: iso(q.created_at), expiresAt: iso(q.expires_at), checkedAt: iso(checkedAt), askerId: q.asker.id,
    resolvedAt: q.resolved_at === null ? null : iso(q.resolved_at), answer: null };
  let status = q.state === 'answered' ? 'invalid_answer' : q.state;
  if (q.state !== 'answered' && q.answer !== null) throw new Error('Unresolved Question includes an unexpected answer.');
  if (q.state === 'answered') {
    const answer = q.answer;
    try {
      if (!answer || answer.text !== null || answer.responder?.id !== request.target_user_id
        || !request.options.some((option) => option.value === answer.value && option.label === answer.label)) throw new Error('Invalid answer.');
      observation.answer = { value: answer.value, label: answer.label, responderId: answer.responder.id, answeredAt: iso(answer.answered_at) };
      validateObservation(observation, 'answered', request); status = 'answered';
    } catch { observation.answer = null; }
  }
  validateObservation(observation, status, request);
  return { status, observation };
}

export function assertParticipantRoom(rooms, room, participantId) {
  if (!Array.isArray(rooms) || rooms.length > 1000) throw new Error('Invalid room inventory.');
  const matches = rooms.filter((item) => item?.invite_code === room), selected = matches[0];
  if (matches.length !== 1 || selected.type !== 'standard' || selected.is_public !== false || !Array.isArray(selected.members)
    || selected.members.length > 1000 || !selected.members.some((member) => member?.user_id === participantId)) throw new Error('Use a granted standard private room containing the named participant.');
}
