---
id: <kebab-case-id>
enforced_by: text   # architecture | types | lint:<rule> | ci:<command> | hook | test:<path> | text
source: <where this rule comes from: CLAUDE.md, review on <date>, run <ticket>, learned>
evidence: <runs it came from, e.g. .forge/runs/12/dev, .forge/runs/31/dev>
---

# <Rule in one imperative sentence>

**Why:** <the constraint or incident behind it>

**Bad**
```
<smallest example of the mistake>
```

**Good**
```
<the accepted way>
```

<!-- A Default (a question the user keeps answering the same way) replaces Bad/Good with:

**When:** <the situation in which the question comes up>

**Default:** <what to do without asking; the user can still override it in decisions.md>

**Proposed guard:** <only when a lint rule, type, test or hook could enforce it; for the user to accept>
-->
