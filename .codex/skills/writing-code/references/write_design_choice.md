# Writing a DESIGN CHOICE

Follow these steps to document a DESIGN CHOICE. 

1. Create a comment, within the code (or as near as possible to where it is used, if possible).
    - The comment should look something like this:

        ```
        DESIGN CHOICE: {N} {DESIGN_CHOICE_TITLE}
        (See {PATH_TO_DESIGN_CHOICE_MD_FILE_FROM_PROJECT_ROOT}).
        {SHORT DESCRIPTION}
        ```

    - Where `N` is a 4 digit, zero-padded numerical id of the design choice.
        - The ID should increment by 1 for each new design choice (see existing design choices in `docs/design_choices`). 
    - Here are some examples:

      ```js
      // DESIGN CHOICE: 0001 locale injection.
      // (See docs/design_choices/0001_locale_injection.md).
      // Use `firefox_user_prefs["intl.accept_languages"]` (instead of `locale` or 
      // `languages`) to set locale and language details.
      ```

      ```python
      # DESIGN CHOICE: 0036 baba for wawa api calls
      # (See docs/design_choices/0036_wawa_api_calls.md).
      # Use `baba` library for making api calls to the `wawa` service (instead 
      # of `booboo` library) to avoid random disconnection issues.
      ```

    - The important part of this `DESIGN CHOICE:` comment, is that it should be easy for me to 
      search my entire code base, for e.g. `DESIGN CHOICE: 0001` and find all the places where 
      this design choice affects my code.
    - NOTE: in some cases it may be tricky or impossible to do one of these inline comments.
        - e.g. if a design choice is made about contents of a JSON file (which dont allow comments).
        - Try to make a best effort to place it somewhere, perhaps in a part of code that loads this other content.
        - Or, if it is a project-wide decision (e.g. choice of language/framework/package manager, then a good place may be the project's README file).
        - But, in some cases it may be impossible, or impractical to place the comment anywhere, so, in these extreme cases, just skip the comment.

2. Create a DESIGN CHOICE markdown file.
    - Design choice files are stored in the following location.

      ```
      docs/design_choices/{N}_{SLUG}.md
      ```

    - Where `N` is a 4 digit, zero-padded numerical id of the design choice.
    - Where `SLUG` is a short snake cased name that meaningfully identifies what it is about.
    - The contents of the design choice file should be formatted similar to this:

        ```
        # DESIGN CHOICE: {N} - {TITLE}

        {SHORT_SUMMARY}

        ## Attempted Approaches and Issues

        {DESCRIPTION_OF_APPROACHES}

        ## Choice Made

        {DESCRIPTION_OF_FINAL_CHOICE}

        ```
       
        - The `SHORT_SUMMARY` should describe what we are trying to do, and the kinds of issues faced along the way.
            - It could potentially also include information about the environment, or package versions if the issue might be a version-specific or environment-specific thing.
            - It could also include a `REVISIT: YYYY-MM-DD` line, if it is something that we should revisit again in the future (e.g. we had to do something really hacky to get around an issue with a library that could get fixed in a few months).
        - The `DESCRIPTION_OF_APPROACHES` section describes in detail the alternative approaches that were tried/considered.
            - Feel free to organize it as markdown subsections if that helps keep things more organized.
            - Could include code blocks of snippets of actual code used.
            - Describe the issues or concerns encountered with each approach.
        - The `DESCRIPTION_OF_FINAL_CHOICE` section should describe the approach that was actually used in the end.
            - Describe how/why this approach solves the problem.
            - Potentially describe any caveats.
