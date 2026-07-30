---
name: writing-code
description: Conventions for writing any new code to a file. Do not invoke if you are simply copying/pasting existing code from a template.
metadata:
  version: "0.3.3"
  updated: 2026-07-10
---

## Trigger Handling

Use this skill for all code you write into a file (that isn't copied/pasted from a template).

## Workflow

1. I want you to adhere the general Coding Conventions outlined below for all code.
2. Pay attention to `DESIGN CHOICES` notes below.
3. Aditionally, the following conventions should be adhered to depending on the code language (and scope) you are writing.
  - [Conventions to apply for typescript code](./references/typescript.md)
  - [Conventions to apply for react tsx code](./references/react.md)
  - [Conventions to apply for HTML code that is within a React/Astro project](./references/html_framework.md)
  - [Conventions to apply for Styling that uses SASS or SCSS code](./references/styling_sass.md) (Use SASS when the project uses a framework like Astro/React.)
  - [Conventions to apply for standalone HTML code that is not run using a framework](./references/html_standalone.md)
  - [Conventions to apply for Styling that uses CSS code](./references/styling_css.md) (Use CSS when project just uses static HTML content with no frameworks).

## General Coding Conventions

Conventions to apply generally to all code. Keep the following things in mind (where applicable).

- Filenames
    - Use meaningful easy to understand filenames.
- Undestandability
    - Avoid cramming too much logic into a single line.
    - Prefer code that is simple and easy to interpret, even if it takes up more lines of code.
- Comments
    - Explain what chunks of code do, in simple terms that allow anyone to quickly understand what each portion of code is doing.
    - I should be able to undestand what all parts of the code does, without reading any lines of code, just by reading through the inline comments and docstrings.
    - Any non-obvious approaches or design choices should be commented in detail. Explain why the more obvious approach was not chosen. And explain why this approach is more desirable.
- Functions
    - Functions should use docstrings to explain what they do, and how to use them, optionally with some examples if it is not obvious how they should be used.
    - Prefer using key-value named arguments, instead of positional arguments if there is more than 1 argument. 
        - However, If the order of the arguments is semantically meaningful, e.g. `renameFile(originalName, newName)`, or are interchangeable (e.g. `add(val1, val2)`) then it is fine to use positional arguments.
- Bug Catching
    - Make the code as easy to debug as possible.
    - Make good use of try/catches, and meaningful/helpful error messages.
- Indentation
    - Use spaces.
    - Do NOT use tabs.

## Design Choices

When writing code, you sometimes have to make big decisions about how to solve a problem. In most cases, these are small trivial decisions. But in some cases they require special attention and even explicit documentation.

There are 4 categories of `DESIGN CHOICES` that require being documented.

1. A "gotya" fork. This is where there may be several intuitive approaches to solving a problem, but one (or more) of the attempts lead to undesirable issues. 
    - So, in order to prevent falling into that same trap again in the future by accident, we document the approaches that lead to issues, and why the final approach we landed on avoided those issues.
2. A non-obvious approach to solving a problem. Perhaps there is a more "obvious" approach to dolving the problem, but that approach resulted in undesirable issues.
    - So we want to avoid falling into that same trap again in the future by accident.
3. A major decision about solving a problem, where the alternatives are all equally good, but each approach fundamentally changes the direction and approaches for all downstream tasks.
    - e.g. chosing a framework or library that fundamentally changes how the rest of the code is written, and where this choice cannot act as a simple plugin-replacement (with minor changes) for another choice.
4. The "least bad" approach.
    - Perhaps there are NO good approaches to solving an problem.
    - Perhaps all approaches are bad in some way. Perhaps all involve doing something hacky.
    - In this case, we want to chose the least bad approach, and why this one is less bad than the others.
    - Or, it may even be the only way to solve the issue, but it is hacky, or flaky, and we want to document why we had to do it this way, and that we should be cautious of how it behaves.

There are 2 components to a DESIGN CHOICE. 

1. An inline comment in the code (starting with `DESIGN CHOICE: {N}`)
2. A corresponding markdown file that explains in detail that design choice (why it was made, alternatives considered, and why the current solution was chosen instead of the alternatives).


If you are looking at existing code, and see a `DESIGN CHOICE: {N}` that you want to get a deeper understanding of why that choice was made before editing the code, look for a markdown file `docs/design_choices/{N}_{SLUG}.md`.

If, however, you are writing some code, and you need to write a new DESIGN CHOICE, see [./references/write_design_choice.md](./references/write_design_choice.md) for details about how to properly format a design choice.

