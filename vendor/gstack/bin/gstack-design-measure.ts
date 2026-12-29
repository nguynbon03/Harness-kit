#!/usr/bin/env node
process.exit(require("./gstack-bridge.cjs").run("gstack-design-measure.ts", process.argv.slice(2)) || 0);
