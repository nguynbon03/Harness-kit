#!/usr/bin/env node
process.exit(require("./gstack-bridge.cjs").run("gstack-motion-capture.ts", process.argv.slice(2)) || 0);
