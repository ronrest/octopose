# Octopose

--------------------------------------------------------------------------------

- [Mocap Research](./docs/mocap_research.md)
- Page Details
    - [simpleface](./docs/page_simpleface.md)
    - [facemesh](./docs/page_facemesh.md)
    - [facemeshCalc](./docs/page_facemeshCalc.md)
    - [pose](./docs/page_pose.md)
    - [blendshapes](./docs/page_blendshapes.md)
-
- [Design Choices](./docs/design_choices/)
- 
- [Initial Project Setup](./docs/initial_setup.md)

--------------------------------------------------------------------------------

`Octopose` is a web application project that gives basic demonstrations of markerless motion capture in real time on the browser using only a webcam.

It is intended to be a starting point for other projects that rely on motion capture.


## Requirements

- NVM with the Node version in `.nvmrc`
- PNPM
- A modern browser with WebGL support

## Setup

```bash
pnpm install
```


## Development

Prepare each terminal session before running Node or PNPM commands:

```bash
source ./prepareNode.sh
```

Then use the project scripts:

```bash
pnpm dev              # Serves live dev server on port 4321
pnpm dev --port XXXX  # Serves live dev server on a custom port
pnpm typecheck
pnpm lint
pnpm build
PLAYWRIGHT_HTML_OPEN=never pnpm playwright test
```

## Using

```bash
pnpm build
pnpm preview         # Serves on port 4321
pnpm preview XXXX    # Serves on a custom port
```
