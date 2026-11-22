## What changed

Describe the user-visible behavior and which part of the project you changed.

## How to try it

1. Run `npm ci` if dependencies changed, then `npm run dev`.
2. Open the relevant route.
3. Describe the expected result.

## Validation

- [ ] `npm run check:overlay` passes if the warp lab or helper changed.
- [ ] Relevant browser checks are complete; attach a screenshot for visual changes.
- [ ] `npm run build` passes, or a specific existing/environment failure is documented.
- [ ] Both `package.json` and `package-lock.json` are included if dependencies changed.
- [ ] No private photos, credentials, `.env.local`, or generated build files are included.

## Review focus

Mention coordinate spaces, mask assumptions, integration contracts, or limitations the reviewer should inspect.
