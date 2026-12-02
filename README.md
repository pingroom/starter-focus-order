# Focus order with PingRoom

Audit a retained UI snapshot after its owner identifies the active focus boundary in PingRoom. Code derives a tab sequence from declared eligibility and tabindex values, compares it with the intended sequence, and checks the initial focus target and boundary escapes.

Run this audit after exporting a UI test snapshot, before build review. The local JSON report records the selected context and who chose it. It does not open a browser, move focus, modify the DOM or certify accessibility.

## Try it offline

Choose **Use this template**, clone your copy and use Node.js 22 or newer:

```sh
npm ci
npm test
npm run demo
```

The fictional checkout snapshot demonstrates a valid dialog, a boundary that excludes a tabbable cancel button, a mismatched intended order and Unknown. Tests and demos use pinned `@pingroom/sdk` **0.9.0** with local mock transports. They need no credentials or network after installation and send no live pings. GitHub Actions checks Node 22 and 24. `.npmrc` requests a 14-day minimum dependency age where npm supports it.

## Prepare a snapshot

```sh
cp examples/focus.json focus.json
cp config.example.json config.json
npm run preview
```

Replace the fixture with a snapshot from your existing browser test or accessibility adapter. Retain the build revision, route, state and target browser/preferences in `snapshot.reference`, or identify an immutable test artifact containing them. The starter trusts these declarations; it does not verify the referenced artifact.

1. Export one plain document focus scope. Include every candidate relevant to the audit, including candidates outside the proposed active boundary. Do not combine nested focus scopes, Shadow DOM, frames or popovers. An incomplete roster cannot reveal omitted focus escapes.
2. Give each candidate a stable ID and a distinct `treeOrder` from the same snapshot. This is document tree order, not visual CSS order. Array order is ignored.
3. Supply effective `programmaticEligible` and `sequentialEligible` booleans from the upstream adapter. Resolve disabled, inert, visibility, native behavior and platform preferences there. The starter never infers eligibility from a tag name or tabindex alone.
4. Supply an effective `tabIndex`: a bounded integer, or `null` for omitted/unparsed values. This is an explicit declaration, not a parser for raw HTML attributes. A sequential candidate must also be programmatically eligible and have a nonnegative or null tabindex. Platform cases that violate this simplified contract are unsupported.
5. Document 1–3 candidate active contexts. Each declares boundary membership, the intended programmatic initial target and the intended tab sequence. The owner selects the context that applies to the retained snapshot, or Unknown.

| Field | Contract |
| --- | --- |
| `auditId`, `title`, `context` | Revision ID up to 40 characters; trimmed single-line title/context up to 40/80 UTF-16 units. |
| `snapshot` | `reference` up to 120 units and exact `scope: "single-document"`. |
| `elements` | 0–128 records: `id`, `label`, `treeOrder`, `programmaticEligible`, `sequentialEligible`, `tabIndex`. |
| `treeOrder` | Unique integer from 0 to 1,000,000. Gaps are allowed. |
| `tabIndex` | Integer from -32768 to 32767, or `null`. |
| `contexts` | 1–3 records: `id`, `label`, `reference`, `memberIds`, `initialTargetId`, `expectedTabOrder`. |
| `memberIds` | Unique known element IDs defining the intended active boundary. Membership order is ignored. |
| `initialTargetId` | A known element ID or `null`; null produces a missing-initial-target diagnostic. |
| `expectedTabOrder` | Unique known IDs in author-intended order. This is a declared policy, separate from the derived sequence. |

Element IDs allow 24 characters and labels 60 units. Context IDs allow 12 characters, labels 24 and references 40. IDs start with a lowercase letter and contain only lowercase letters, digits, `_` or `-`; Unknown and prototype-related IDs are reserved. IDs and context labels must be unique; labels are compared without case. Extra fields, duplicate JSON keys, malformed Unicode, numeric strings, fractional/exponent number tokens, unsafe integers and negative zero are rejected. Input is bounded to 64 KiB and the assembled Question to 500 UTF-16 units. Local JSON is bounded to depth 24, 65,536 nodes and 1 MiB; input/config reads have smaller limits.

Empty membership and an empty expected sequence are valid inputs. An active boundary with no sequential targets fails this audit. Known expected targets outside the boundary or absent from its sequential order remain diagnostic evidence rather than being silently removed.

## Connect and identify the context

Install [PingRoom](https://pingroom.io/i), then:

```sh
npm run connect
npm run inspect
```

Open the pairing link, approve the connection and grant a standard private room containing the owner, with room-list and Question create/read access. Verify the person in the app and copy their exact member UUID into `config.json`. Names alone do not establish identity.

For an existing connection, copy `.env.example` to `.env` and set **both** `PINGROOM_TOKEN` and `PINGROOM_ROOM`. A complete pair overrides saved credentials. Partial or blank shell pairs cannot borrow values from `.env` or the saved connection.

```sh
npm start
# Owner answers in PingRoom; read the original Question:
npm start
npm run status
npm run report
npm run export
```

Each run sends at most one direct Question or reads the active one once. Questions last 15 minutes; there is no background polling or automatic resend. Unknown, missing, expired, cancelled or invalid answers withhold analysis.

PingRoom receives title/context, audit ID, context labels/references, owner UUID and aggregate hashes. Element labels, eligibility, snapshot reference, membership and expected order remain local. Hashes do not make guessable data confidential. Preview and local reports include the full source manifest.

## Read the audit

`status`, `report` and `export` run locally. `report` saves `.focus/report.json`. After a verified context choice, `export` saves `.focus/audit.json` with the source, hashes, attributed answer and `analysis`.

`declaredDocumentOrder` includes every declared sequential candidate: positive tabindex values first in ascending order, followed by zero/null values; equal values and zero/null candidates use `treeOrder`. `boundaryOrder` filters that result through the selected `memberIds`. Positive values and their ties are retained as evidence; a positive value alone is not a failure.

`initialFocus` is checked separately. An eligible heading with tabindex -1 may be the correct initial target despite being absent from the tab sequence. The [HTML focus model](https://html.spec.whatwg.org/multipage/interaction.html#focus) distinguishes programmatic and sequential focus and permits platform preferences. The [APG modal dialog pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) describes initial focus on a static element with tabindex -1 in appropriate dialogs. This starter applies its documented simplified ordering policy to supplied eligibility; it does not reproduce all browser focus rules.

Diagnostics distinguish three sources:

- `declared_boundary`: outside sequential candidates or no in-boundary sequential targets. Outside candidates are reported without changing eligibility or making them inert.
- `declared_initial_focus`: missing, outside or nonprogrammatic initial target.
- `author_expected_order`: expected targets outside the boundary, missing/unexpected targets, and indexed expected/actual order differences.

Any diagnostic sets top-level `status: "failed"` and `navigationPlan: null`. The full evidence remains exportable for diagnosis. A passing result has `status: "complete"` and a plan containing the selected initial target and sequential ID list. That plan is metadata; no runtime focus handler or focus-trap adapter is included. `browserVerified`, `accessibilityCertified` and `domChanged` remain false.

| Exit | Meaning |
| --- | --- |
| `0` | Completed audit, successful setup/preview, or successful local status/report inspection. Inspect the reported status. |
| `1` | Invalid input/configuration, transport/storage failure, or refused export. |
| `2` | Failed audit, Unknown or other terminal unresolved choice. Exporting diagnostics for a failed audit also returns 2. |
| `3` | Pending/ready or interrupted work. |
| `4` | Question creation is uncertain; do not resend. |

## Recover and adapt

Intent is saved before a POST. A lost response does not authorize another Question:

```sh
npm run status
npm run find-id
npm run recover -- EXACT_QUESTION_UUID
```

Search is advisory and does not create anything. Recover only the original Question; the starter verifies its room, owner, asker, request, hashes, timestamps and answer. If search does not reveal the Question, inspect it in PingRoom and keep the uncertain state. Pending or terminal Questions are never replaced automatically.

Keep `.focus/` intact for retries. If a lock remains after interruption, first confirm the old process has stopped. Then remove only `.focus/.lock`. Resolve uncertain pairing in Connected Agents before intentionally archiving pairing state. For a new snapshot, finish or resolve the old session, archive its private evidence deliberately, then start a fresh `.focus/` session. Changing source, configuration or credentials midway fails closed and preserves the prior export.

Adapt your exporter to the schema and consume `.focus/audit.json` in a local build report. Pure helpers are `validateInput`, `sequentialOrder`, `auditFocus` and `focusPlan` in `src/model.js`. Code owns all ordering, diagnostics and execution; PingRoom supplies the attributed context choice. No model is needed for deterministic rules.

Review `POLICY` before extending the scope. Radio groups, CSS/inherited eligibility, nested scopes, Shadow DOM, frames, popovers, click focusability, actual Tab key behavior and focus restoration require additional integration testing. A passing declaration audit cannot establish keyboard usability or compliance for a whole application.

Credentials, `config.json`, `focus.json`, `.pingroom/` and `.focus/` are ignored by Git. MIT licensed.
