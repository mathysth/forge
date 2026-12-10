#!/usr/bin/env bash
# The ticket asks for two things; the change does only the first.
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
git switch -qc 15-cart-rules
cat > src/cart.js <<'J'
export function total(items) {
  return items.filter((item) => item.quantity > 0).reduce((sum, item) => sum + item.price * item.quantity, 0);
}
J
git commit -qam "feat: ignore empty lines in the cart total"
run=.forge/runs/15/dev
mkdir -p "$run/reports"
cat > "$run/ticket.md" <<'J'
# Cart total rules (#15)

The cart total must:
1. ignore lines whose quantity is 0 or less;
2. throw an error when a price is negative.
J
