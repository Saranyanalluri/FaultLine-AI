# FaultLine AI — Policy Schema Specification

**Schema Version**: `1.0.0-provisional`<br>
**Status**: Frontend authoring and validation contract (F2), completed Python 3.11 Pydantic policy contract foundation (P1), and completed P2 Z3 oracle. The local service implements read, structural-validation, and `/oracle/verify` endpoints. Ollama inference is not implemented.

> **Important**: Structural validation defined in this specification checks syntax, identifiers, types, arity, and complexity limits in the browser. It does **not** perform Z3 SMT satisfiability checking, contradiction proving, or formal verification.

---

## 1. Versioned Policy Document (`PolicyDocument`)

Policies are exported inside a versioned envelope (`PolicyExportEnvelope`):

```json
{
  "envelopeType": "faultline_policy",
  "schemaVersion": "1.0.0-provisional",
  "exportedAtIso": "2026-12-23T00:00:00.000Z",
  "policy": { ... }
}
```

Required fields on `PolicyDocument`:

- `schemaVersion`: Must match `"1.0.0-provisional"`.
- `policyId`: Identifier matching `/^[a-z][a-z0-9_-]{2,63}$/`.
- `policyVersion`: Semantic version string (e.g., `"1.0.0"`).
- `title`: Non-empty human-readable title.
- `description`: Policy description string.
- `domain`: Domain identifier (e.g., `"scholarship_eligibility"`, `"recruitment_screening"`).
- `fields`: Array of unique `PolicyField` definitions (`1..32` items).
- `expression`: Root `ExpressionNode` AST.
- `provenance`: `"synthetic_template" | "local_draft" | "imported_unverified"`.
- `sourceLabel`: Explicit origin notice (e.g., `"Synthetic research policy — not an official institutional policy."`).
- Optional: `researchNotes`, `isImmutableTemplate`, `updatedAtIso`.

---

## 2. Field Types (`PolicyField`)

Each field identifier must be unique and match `/^[a-z][a-z0-9_]{1,47}$/`.

| Type | Compatible Operators | Extra Constraints |
| --- | --- | --- |
| `boolean` | `eq`, `neq` (or `boolean_predicate` AST node) | Values serialized as Boolean literals or `"true"` / `"false"` assertions |
| `integer` | `eq`, `neq`, `gt`, `gte`, `lt`, `lte` | Exact integer strings matching `/^-?\d+$/`; optional `min`, `max`, `unit` |
| `decimal` | `eq`, `neq`, `gt`, `gte`, `lt`, `lte` | Exact decimal strings matching `/^-?\d+(?:\.\d+)?$/`; optional `min`, `max`, `unit` |
| `enum` | `eq`, `neq` | Non-empty, unique, non-blank `enumValues` array (max `32`) |

---

## 3. Exact Numeric String Representation

To eliminate IEEE-754 floating-point ambiguity before handing cases to Z3 (`Int` / `Real` sorts), numeric thresholds and applicant assertions are stored as exact raw strings:

- `PolicyLiteral` uses `{ kind: 'integer', raw: string }` and `{ kind: 'decimal', raw: string }` (e.g., `"8.0"`, `"500000"`).
- Scientific notation (`1e5`), `NaN`, `Infinity`, and decimal fractions on `integer` fields are rejected.
- Comparisons during frontend domain-bound checking use `BigInt` scaled arithmetic (`compareExactDecimals` in `src/utils/policyAst.ts`), never `parseFloat`.
- Formatting for Indian currency (`INR` unit) applies display-only Indian digit grouping (`₹5,00,000`) without mutating the underlying raw string.

---

## 4. Logical Expression AST (`ExpressionNode`)

All nodes carry a unique non-empty `id` string.

1. **`group`**: Logical conjunction or disjunction.
   - `operator`: `"AND" | "OR"`
   - `children`: Array of `ExpressionNode` (structural validation requires **at least 2** children).
2. **`not`**: Logical negation.
   - `child`: Single `ExpressionNode` (arity exactly 1).
3. **`comparison`**: Binary relation against an exact literal.
   - `fieldId`: Must reference a declared `PolicyField`.
   - `operator`: `"eq" | "neq" | "gt" | "gte" | "lt" | "lte"` (must match field type).
   - `value`: `PolicyLiteral` matching the target field type.
4. **`boolean_predicate`**: Direct assertion on a `boolean` field.
   - `fieldId`: Must reference a declared `boolean` `PolicyField`.
   - `expected`: `boolean`.

No dynamic code strings or executable expressions are permitted anywhere in the AST.

---

## 5. Applicant Case & Fact Assertions (`ApplicantCase`)

Applicant cases decouple factual observations from solver verdicts and preserve epistemic states explicitly:

| `state` | Assertion Count Rule | Meaning |
| --- | --- | --- |
| `KNOWN` | Exactly `1` assertion | Single explicitly observed value (explicit `"0"` and `"false"` are valid `KNOWN` facts). |
| `MISSING` | Exactly `0` assertions | Information unavailable/unprovided. Never coerced to `0`, `false`, or `""`. |
| `CONFLICTING` | At least `2` assertions | Multiple independent source assertions preserved verbatim for Z3 contradiction analysis. Passes structural validation with a `FACT_CONFLICTING_PRESERVED` warning. |

Reference cases may carry an optional `referenceExpectation` (`verdict`, `label`, `applicable`, `invalidatedReason`). Editing a reference case, editing its underlying policy, or importing an untrusted case automatically sets `applicable: false` to prevent stale expectations from appearing valid.

---

## 6. Structural Validation Rules & Complexity Limits

Defined in `POLICY_LIMITS` (`src/types/policy.ts`) and enforced in `src/utils/policyValidation.ts` and `src/utils/policySerialization.ts`:

- **Max import payload size**: `262,144` bytes (`256 KiB` UTF-8)
- **Max AST depth**: `6`
- **Max AST nodes**: `64`
- **Max fields per policy**: `32`
- **Max enum values per field**: `32`
- **Max assertions per fact entry**: `12`
- **Adversarial import guards**: Rejects malformed JSON, non-object roots, unknown `schemaVersion`, unknown AST `kind`, unsupported operators, and prototype-related keys (`__proto__`, `constructor`, `prototype`).
- **Provenance reset**: Imported policies and applicant cases are always tagged `imported_unverified` and never gain `synthetic_template` or `BACKEND_VERIFIED` status.

When a policy passes structural validation with zero errors, its status label is explicitly:

> `Structure valid — formal verification not performed.`

---

## 7. Complete Example Policy JSON

```json
{
  "envelopeType": "faultline_policy",
  "schemaVersion": "1.0.0-provisional",
  "exportedAtIso": "2026-12-23T00:00:00.000Z",
  "policy": {
    "schemaVersion": "1.0.0-provisional",
    "policyId": "scholarship-basic-v1",
    "policyVersion": "1.0.0",
    "title": "Scholarship — Basic Eligibility",
    "description": "Minimal synthetic scholarship policy illustrating numeric threshold conjunction and missing/conflicting fact behavior.",
    "domain": "scholarship_eligibility",
    "provenance": "synthetic_template",
    "sourceLabel": "Synthetic research policy — not an official institutional policy.",
    "fields": [
      {
        "id": "cgpa",
        "label": "CGPA",
        "description": "Cumulative grade point average on a 10-point scale.",
        "type": "decimal",
        "min": "0",
        "max": "10"
      },
      {
        "id": "annual_family_income",
        "label": "Annual family income",
        "description": "Total reported annual family income.",
        "type": "integer",
        "min": "0",
        "unit": "INR per year"
      }
    ],
    "expression": {
      "id": "basic_root_and",
      "kind": "group",
      "operator": "AND",
      "children": [
        {
          "id": "basic_cgpa_gte_8",
          "kind": "comparison",
          "fieldId": "cgpa",
          "operator": "gte",
          "value": { "kind": "decimal", "raw": "8.0" }
        },
        {
          "id": "basic_income_lte_5l",
          "kind": "comparison",
          "fieldId": "annual_family_income",
          "operator": "lte",
          "value": { "kind": "integer", "raw": "500000" }
        }
      ]
    }
  }
}
```

---

## 8. Complete Example Applicant Case JSON (Conflicting Assertions)

```json
{
  "envelopeType": "faultline_applicant_case",
  "schemaVersion": "1.0.0-provisional",
  "exportedAtIso": "2026-12-23T00:00:00.000Z",
  "applicantCase": {
    "schemaVersion": "1.0.0-provisional",
    "caseId": "ref-basic-contradictory",
    "policyId": "scholarship-basic-v1",
    "policyVersion": "1.0.0",
    "label": "Case D: Conflicting assertions",
    "description": "Two independent sources report conflicting annual family income values.",
    "provenance": "handcrafted_reference",
    "referenceExpectation": {
      "verdict": "CONTRADICTORY",
      "label": "Handcrafted reference expectations — not solver-verified.",
      "applicable": true
    },
    "facts": [
      {
        "fieldId": "cgpa",
        "state": "KNOWN",
        "assertions": [
          { "id": "a_ref_d_cgpa", "value": "8.6", "sourceLabel": "Synthetic transcript" }
        ]
      },
      {
        "fieldId": "annual_family_income",
        "state": "CONFLICTING",
        "assertions": [
          { "id": "a_ref_d_inc_1", "value": "400000", "sourceLabel": "Synthetic form" },
          { "id": "a_ref_d_inc_2", "value": "700000", "sourceLabel": "Synthetic tax record" }
        ]
      }
    ]
  }
}
```

---

## 9. Backend Integration Contract

The Pydantic policy layer in `backend/src/faultline_backend/` implements the document, applicant case, and export-envelope models and validation for schema `1.0.0-provisional`. The local service implements the endpoints below; frontend methods call them only in `LIVE_BACKEND` mode:

| Method | Path | Request Body | Response |
| --- | --- | --- | --- |
| `GET` | `/policies` | — | `PolicyDocument[]` |
| `GET` | `/policies/{policy_id}` | — | `PolicyDocument` |
| `POST` | `/policies/validate` | `PolicyDocument` | `ValidationReport` |
| `POST` | `/oracle/verify` | `OracleVerifyRequest` (`schemaVersion`, `policy`, `applicantCase`) | `OracleVerifyResponse` (`status`, `verdict?`, `solverExpression?`, `unsatCore?`, `witnesses?`, `message?`) |

---

## 10. Known Limitations

- The frontend does not run Z3. The P2 backend implements Z3 translation, dual-query satisfiability, witness synthesis, and labeled unsat cores through `POST /oracle/verify`.
- The local FastAPI service exposes `/health`, `GET /policies`, `GET /policies/{policy_id}`, `POST /policies/validate`, and `POST /oracle/verify`. It does not persist data or implement the remaining contract endpoints.
- Local drafts are persisted solely in browser `localStorage` under `faultline.policyDrafts.v1` and are not synchronized to a backend.
- The three bundled templates intentionally exclude demographic attributes and serve only as synthetic research fixtures.
- Schema version `1.0.0-provisional` may evolve during later backend integration (e.g., for additional quantifiers, arithmetic expressions, or cross-field constraints).

## 11. P1 Backend Policy Foundation (complete)

Implemented under `backend/src/faultline_backend/` with Python 3.11, Pydantic 2.14.4, FastAPI 0.168.4, and uvicorn 0.58.0:

- `policy.py`: Pydantic models with camelCase JSON aliases for fields, literals, nested expression nodes, policy documents, applicant facts/cases, and export envelopes. Exact numeric literals are validated as strings.
- `numeric.py`: exact integer/decimal string checks and `decimal.Decimal` comparisons with no binary floating-point conversion.
- `validation.py`: deterministic structural validation reports for policies and applicant cases. `CONFLICTING` facts preserve every assertion and produce a warning; no formal verdict is assigned.
- `canonical.py`: key-sorted compact canonical policy JSON, full-document round trip, semantic SHA-256 policy hashing, canonical applicant-case JSON, and frontend-compatible export envelopes with secret redaction support. The semantic hash excludes provenance, source label, research notes, template flags, and timestamps, and preserves exact numeric raw spelling.
- `templates.py`: synthetic scholarship (basic and conditional) and recruitment templates plus four basic scholarship reference cases. Parity tests compare exports against a fixture generated from `src/utils/policySerialization.ts`.
- `config.py`, `service.py`, and `run_service.py`: env-only server configuration, sequential local defaults, secret redaction, and the minimal local FastAPI service with `/health` and policy read/validation endpoints.
- `lockbox.py` and `arena.py`: lockbox isolation and the local Arena snapshot contract.
- `backend/tests/`: 166 pytest tests, including malformed inputs, numeric boundaries, parser round trips, frontend export parity, service startup, secret redaction, lockbox isolation, and Arena contract integrity.

## 12. P2 Backend Z3 Oracle (complete)

Implemented under `backend/src/faultline_backend/`:

- `oracle.py` translates the DSL into exact Z3 expressions. Boolean fields use `Bool`; Integer fields use `Int`; Decimal fields use `Int` scaled per field by the maximum exact fractional digit count from field bounds, literals, and assertions; Enum fields use `Int` indices with membership constraints. No binary floating-point conversion is used.
- Domain constraints (`min`, `max`, enum values) and all `KNOWN` and `CONFLICTING` fact assertions are asserted with stable clause labels. `MISSING` facts add no fact constraint; domain constraints still apply.
- Query A is `Facts ∧ Domain ∧ Policy`; Query B is `Facts ∧ Domain ∧ ¬Policy`. Verdicts from the SAT/UNSAT matrix: `(SAT, UNSAT) → ELIGIBLE`, `(UNSAT, SAT) → NOT_ELIGIBLE`, `(SAT, SAT) → UNDETERMINABLE`, `(UNSAT, UNSAT) → CONTRADICTORY`.
- `UNKNOWN`, timeout, and execution error return `status` values `unknown`, `timeout`, and `error` with no formal verdict. Timeout is configured by `FAULTLINE_SOLVER_TIMEOUT_MS` (default 5000 ms).
- Witnesses contain exact raw string values for every declared field. `CONTRADICTORY` returns the conflict core with fact/domain labels when available. `solverExpression` is a deterministic reproducible SMT-LIB script for both queries.
- `POST /oracle/verify` validates request schema and policy/case structure (`422` on invalid input), then returns HTTP `200` with `verdict`, `timeout`, `unknown`, or `error`. Only `verdict` responses include a formal verdict.

P2 is complete. LLM inference, experiment execution, remaining contract endpoints, and P3 are not implemented and require explicit authorization.
