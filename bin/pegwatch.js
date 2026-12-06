#!/usr/bin/env node
import { main } from '../src/cli.js';

main().then((code) => { if (code !== null) process.exitCode = code; }).catch((e) => {
  process.stderr.write(`pegwatch: ${e.message}\n`);
  process.exitCode = 1;
});
