# jsdiff 8.0.4 (partial)

Upstream: https://github.com/kpdecker/jsdiff, npm package `diff` 8.0.4.
License: BSD-3-Clause, see LICENSE in this folder.

Unmodified CommonJS build files, only what `structuredPatch` needs:
`patch/create.js`, `diff/line.js`, `diff/base.js`, `util/params.js`.
Used by `src/pi/review.cjs` to number old and new lines. It never writes files.
