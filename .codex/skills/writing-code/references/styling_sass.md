# Code Conventions for styling using SASS/SCSS

- Do not edit the `global.scss` file.
    - This file acts as the baseline for the styling.
- But feel free to extend on it, and override styles/values/variables in a new file.
- Use meaningful class/id names if creating new ones.
- Add `sass` style comments to explain what non-obvious styling properties do, and why they were added. Mention what would happen if it is not icluded.
- Sections
    - Break up and group the sass/css rules into meaningful sections, separated by comments like this:

    ```
    // =============================================================================
    // SECTION NAME
    // =============================================================================
    // SUBSECTION 1

    // SUBSECTION 2

    ```

    - This makes it easy to navigate and understand what sections of CSS code is for.
    - An example of how to break it up may be:
        - page navbar (as a main section)
        - dropdown menu (as a subsection)
        - some big widget (as a main section)
        - some inner widget (as a subsection)


