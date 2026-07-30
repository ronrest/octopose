---
name: zod-validation
description: zod validation. For when you need to validate input data at runtime.
metadata:
  version: "0.1.0"
  updated: 2026-06-30
---

## Zod Validation Workflow

Whenever you need to parse and perform validation using zod, use `safeParse()`, and check for parsing/validation errors using the following pattern:

```ts
// 1. Create a schema
const zodSchema = ...

// 2. Parse and validate the raw data
const result = zodSchema.safeParse(rawData);

// 3. Handle validation errors
if (!result.success) {  
  const issues = result.error.issues;
  const formattedIssues = issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`).join("\n");
  const newError = new Error(`VALIDATION ISSUES:\n${formattedIssues}`);
  newError.name = "validationError";
  throw newError;
}
```
