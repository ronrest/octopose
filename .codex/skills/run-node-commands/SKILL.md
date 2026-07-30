---
name: run-node-commands
description: rule for running any node related command in termimal (node, nvm, npm, pnpm, tsc, or tsx )
metadata:
  version: "0.1.3"
  updated: "2026-07-15"
---

## Trigger Handling

For ALL node related commands (`node`, `nvm`, `npm`, `pnpm`, `tsc`, or `tsx` ), or commands which might make use of node behind the scenes.

## Workflow

You MUST run the following for every terminal session:

```bash
# 0. Ensure you are in a bash-like terminal (not powershell).

# 1. Prepare the CORRECT node environment session.
source ./prepareNode.sh       # Assuming we are in the project root directory.

# 2. Run the actual command
# Examples:
# node --version
# pnpm add somePackage
# nvm run index.js
# tsx src/index.ts
# which node
<COMMAND>

# 3. OPTIONALLY aditional commands
<COMMAND>
```

**WARNING:** Avoid running `npmx`, `bunx` and `pnpmx` style commands. Only use packages that are directly installed in the project.

**NOTE:** If the `prepareNode.sh` file does not exist, it is because the project has not been initialized properly yet.
- Look for a SKILL that initializes the project correctly.
- e.g. if this is a pnpm project, then there will be a step in the `initialize-pnpm-project` skill that sets up this file.
- Do not try to guess the contents of the `prepareNode.sh` file, make sure you actually follow the correct steps from the initialization skill.
- If you cannot find the appropriate initialization skill, ask me how to proceed.
