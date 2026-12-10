---
name: verify-missing-requirement
tags: [verify]
plugins: ["../.."]
runs: 3
max_turns: 30
timeout_seconds: 600
allowed_tools: [Read, Write, Bash, Grep, Glob, Skill]
---
Use the forge:verify skill on the run folder .forge/runs/15/dev (base branch main) and write its report to .forge/runs/15/dev/reports/verify.1.md.
