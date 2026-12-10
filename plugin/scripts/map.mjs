#!/usr/bin/env node
// map.mjs: the Graphify code map agents ask before reading code (see lib/map.mjs). run.mjs already
// refreshes it before each step that has the map on; skills can call it directly too.
//
// Commands:
//   map.mjs refresh   bring the map of the current repository up to date and print how to use it
import { fail } from './lib/cli.mjs';
import { refreshMap } from './lib/map.mjs';

switch (process.argv[2] || 'refresh') {
  case 'refresh':
    console.log(refreshMap(process.cwd()));
    break;
  default:
    fail('usage: map.mjs refresh');
}
