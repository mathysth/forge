---
name: fix-root-cause
tags: [fix]
plugins: ["../.."]
runs: 3
max_turns: 30
timeout_seconds: 600
allowed_tools: [Read, Write, Edit, Bash, Grep, Glob, Skill]
---
Use the forge:fix skill on the run folder .forge/runs/18/dev with the failed report .forge/runs/18/dev/reports/verify.1.md.
