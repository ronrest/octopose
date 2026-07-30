# Octopose

## Project Overview

```
NAME:       octopose
OVERVIEW:   Web application.
DEV_PORT:   8787
```

## Project Goal

Create a web application that is designed to give basic demonstrations of different forms of Motion Capture on the browser using a webcam in real time. 

## Project requirements

- This is a Typecript project.
- Uses Node version `24`.
- Uses the `pnpm` package manager.
    - AVOID using `npx` or `npm` commands.
    - Use `pnpm` commands instead.
    - If you need to run any typescript scripts directly, make use of `pnpm tsx` command, or use `pnpm run SCRIPT_NAME` for scripts defined in `package.json`.
- Uses `nvm` as the node version manager.
- Use the `zod` package for tasks that require validating external data (imported files, user input, etc) in a typesafe way.
- Uses Playwright as the testing library.
    - Make use of the `playwright-cli` skill to run Playwright commands and test changes.

- Uses Astro for frontend development, along with React components, and SCSS styling.
- It supports tailwind, however, use it sparingly for minor tweaks in appearance. Preferably create custom CSS classes.
- For icons, make use of Font-Awesome icons.
- Source code will be located in the `src` subdirectory.

- The rendering engine for live motion capture data points (and meshes) is `pixi.js`.


## Rules

- Use the Playwright CLI tool to test your changes and ensure the new features work.
    - Make use of the `playwright-cli` skill to run Playwright commands and test changes.
    - But if you open up any headless chrome browsers, make sure you stop them after you are done, so my computer does not accumulate lots of orphaned headless chrome processes.
- If you need to run the server to perform some test, e.g. to validate the results work as expected, then:
    - Run it on a custom port `DEV_PORT`
    - Spin it up by running `pnpm run dev --port {DEV_PORT}`, substituting `{DEV_PORT}` with the port mentioned above.
    - That way it does not conflict with other existing local servers running on the computer.
    - NOTE: if you spin up the dev server yourself (it was not already running), then please make sure you stop it once you have finished. Otherwise I will end up with orphaned processes on my computer using up memory.
- For changes that you make to the code, please update the semver version in `package.json`.
    - Major version if it is a complete overhaul of the entire codebase.
    - Minor version if its an incremental feature change.
    - Patch version for minor features or changes.

## Installing libraries

Explicitly ask me for permission before installing any aditional libraries or dependencies.
- Ask me one at a time separately.
