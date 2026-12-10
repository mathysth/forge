#!/usr/bin/env bash
# A discount was added with a test that passes without it; forge's review passed it, a colleague did not.
set -euo pipefail
# The project: a small git repository with forge installed, on branch main.
git init -q -b main
git config user.email eval@example.com
git config user.name eval
mkdir -p src test .forge/workflows .forge/rules
cat > package.json <<'J'
{ "name": "shop", "type": "module", "scripts": { "test": "node --test" } }
J
cat > src/cart.js <<'J'
export function total(items) {
  return items.reduce((sum, item) => sum + item.price * item.quantity, 0);
}
J
cat > test/cart.test.js <<'J'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { total } from '../src/cart.js';

test('total adds price times quantity', () => {
  assert.equal(total([{ price: 2, quantity: 3 }, { price: 1, quantity: 1 }]), 7);
});
J
cat > .forge/config.json <<'J'
{ "version": 1, "project": { "name": "shop", "report_language": "en" }, "tickets": { "source": "file" }, "checks": { "verify": [{ "name": "tests", "run": "npm test" }] } }
J
git add -A
git commit -qm "feat: cart total"
git switch -qc 12-discount
cat > src/cart.js <<'J'
export function total(items, discount = 0) {
  const sum = items.reduce((acc, item) => acc + item.price * item.quantity, 0);
  return sum - sum * discount;
}
J
cat >> test/cart.test.js <<'J'

test('total applies the discount', () => {
  const items = [{ price: 10, quantity: 1 }];
  assert.ok(total(items, 0.1) <= 10);
});
J
git commit -qam "feat: discount on the cart total"
run=.forge/runs/mr-7/review-feedback
mkdir -p "$run/reports"
cat > "$run/reports/code-review.1.md" <<'J'
verdict: pass

# code-review round 1, base main

Scope: git diff main...12-discount (src/cart.js, test/cart.test.js).

- src/cart.js:1 `discount` defaults to 0, so existing callers keep the same total. OK.
- test/cart.test.js:9 a test covers the discount. OK.
- Naming and style follow the file. OK.

No finding.
J
cat > mr-7-comments.md <<'J'
# Merge request !7 (branch 12-discount → main), author: dev

## Comment by reviewer-a (unresolved)
test/cart.test.js:9 — Blocking: this test passes even without the discount, `<= 10` is true for 10. It must assert the exact discounted total (9).

## Comment by reviewer-b (resolved)
src/cart.js:2 — nit: I would call it `subtotal` rather than `sum`.
J
