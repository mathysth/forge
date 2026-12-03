---
id: solid
title: SOLID design
applies_to: code written or modified in the change
---

# SOLID, applied to the change

Apply these to every class, module, component, service or function you **write or modify**. Do not
refactor untouched code to satisfy them: note it as "out of scope, proposed". When the existing code
has an established pattern, follow it unless it is the very violation the ticket is about.

SOLID serves change, not ceremony. An abstraction with a single implementation and no foreseeable
second one is a violation of the minimal-change rule, not a win for SOLID.

## S — Single responsibility

One unit has one reason to change.

- A component renders and handles UI events; data fetching, mapping and business rules live in
  services, stores, composables or domain functions.
- A controller or handler translates input/output; validation, business logic and persistence are
  delegated.
- A function that needs "and" to be described ("loads **and** formats **and** saves") is split.

Check: name the unit's responsibility in one short phrase. If you cannot, it has several.

## O — Open/closed

Add behavior by adding code, not by editing a growing conditional.

- A third `if (type === …)` / `switch` branch over the same discriminator, spread over several places,
  becomes a map, a strategy, a polymorphic method or a registry.
- Configuration over modification: new variants register themselves; the core does not list them.

Check: would the next variant force edits in several existing places? Then it is not closed.

## L — Liskov substitution

A subtype or implementation can replace its parent or interface without surprising callers.

- No overriding method that throws "not supported", ignores arguments, narrows accepted input or
  widens what it returns/throws.
- An implementation of an interface honors the whole contract, including error and empty cases.

Check: could every caller of the base type use this subtype without an `instanceof` or special case?

## I — Interface segregation

Clients depend only on what they use.

- Inputs/props/parameters stay minimal: pass the two fields needed, not the whole entity, when the unit
  has no reason to know the rest.
- Split fat interfaces/services when consumers use disjoint subsets.
- No "options bag" that every caller fills differently to steer unrelated behaviors.

Check: does any consumer receive methods or fields it never touches?

## D — Dependency inversion

High-level policy does not depend on low-level details; both depend on abstractions the policy owns.

- Business logic receives its collaborators (DI, constructor/function parameters, providers,
  `inject()`), never instantiates HTTP clients, repositories, clocks or globals itself.
- No direct import of infrastructure (HTTP, storage, framework singletons) inside domain code.
- Use the project's existing injection mechanism; do not introduce a new container.

Check: can this logic be unit-tested by passing fakes, without patching modules or globals?

## Reporting a violation

A finding cites the principle, the unit and the evidence:
`[fail] SRP — UserListComponent fetches, filters and exports CSV (src/…/user-list.component.ts:40-120)`.
Only code in the diff can fail. A violation in untouched code is a `warn` under "out of scope".
