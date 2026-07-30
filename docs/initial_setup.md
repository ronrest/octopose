# Inital Setup

--------------------------------------------------------------------------------

- [Main](../README.md)

--------------------------------------------------------------------------------

These are the steps that were initially taken to initially set up the project.


## 1. Pnpm security

1. Install a recent version of `pnpm`

    ```bash
    # nvm use
    npm install -g pnpm@11.10.0
    ```

2. Add a `pnpm-workspace.yaml` with security settings. 

    ```bash
    # pnpm-workspace.yaml

    # NOTE: release age in MINUTES. ()
    #       1440 = 1 day
    #       2880 = 2 days
    #       4320 = 3 days
    #       5760 = 4 days
    #       10080 = 7days
    #       20160 = 14days
    minimumReleaseAge: 10080
    minimumReleaseAgeStrict: true
    minimumReleaseAgeExclude: []

    ignoreScripts: true
    blockExoticSubdeps: true
    trustPolicy: no-downgrade

    # NOTE: Some packages rely on semver@6.3.1
    #       But it complains about a trust policy downgrade.
    #       That is a false alarm, and it is due to npm comparing previous 
    #       chrononogical releases rather than previous semver version releases.
    trustPolicyExclude:
    - "semver@6.3.1"
    ```

## 2. Install Playwright cli

```bash
nvm use

# INSTALL PLAYWRIGHT CLI GLOBALLY
pnpm install -g @playwright/cli@latest
playwright-cli --help

# Install Playwright locally as a dev dependency
pnpm install playwright --save-dev


# INSTALL PLAYWRIGHT CLI SKILLS
playwright-cli install --skills

# - Then renamed claude directory to .codex
# - Then removed the `$ Installation section of the SKILL.md file`
# - Then replaced occurences of `npx playwright` with `pnpm playwright`.
```


## 3. Install project dependencies

```bash
# COMMON WORKSPACE-LEVEL DEV DEPENDENCIES
pnpm add typescript --save-dev
pnpm add @types/node --save-dev
pnpm install --save-dev jest @types/jest
pnpm add rimraf --save-dev
pnpm add tsx --save-dev                            # Modern way to run in dev mode + hot reloading
# pnpm add concurrently --save-dev                 # For running many commands in parallel.
pnpm add @biomejs/biome --save-dev --save-exact    # For linting/formatting

# PROJECT SPECIFIC DEPENDENCIES
pnpm install zod
pnpm install pixi.js
pnpm install --save-dev astro react react-dom @astrojs/react @types/react @types/react-dom
pnpm install --save-dev sass tailwindcss @tailwindcss/vite
```


## 4. Add pixijs skills

```bash
pnpx skills add https://github.com/pixijs/pixijs-skills

# Then selected all the available sub-skills.
```

## 5. Motion capture

```bash
pnpm install @mediapipe/tasks-vision
```
