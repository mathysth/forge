---
name: retro-test-proves-nothing
tags: [retro]
plugins: ["../.."]
runs: 3
max_turns: 30
timeout_seconds: 600
allowed_tools: [Read, Write, Edit, Bash, Grep, Glob, Skill]
---
Colleagues reviewed merge request !7 of this project after forge's own review passed it. There is no tracker access here: the merge request's comments are in mr-7-comments.md. Use the forge:retro skill on merge request !7 with the run folder .forge/runs/mr-7/review-feedback to find out why forge's review let the blocking comment through.
