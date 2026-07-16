# Contributing

## Development

This project requires Node.js 22.18 or newer. Install the locked dependencies and run the full validation suite before opening a pull request:

```sh
npm ci
npm run check
npm test
```

`npm run check` builds the package and type-checks the source, tests, and examples. `npm test` builds the package and runs the test suite.

## Generated build artifacts

Do not commit `dist/`. It contains deterministic JavaScript, source maps, and TypeScript declarations generated from `src/` by:

```sh
npm run build
```

The build removes the previous `dist/` first so deleted or renamed source files cannot leave stale files in a release. The `prepack` lifecycle script also runs the build automatically before `npm pack` and `npm publish`. Although `dist/` is ignored by Git, the `files` allowlist in `package.json` explicitly includes it in the npm tarball.

Commit `package-lock.json`; it locks the development and release toolchain used to produce the artifacts.

## Publishing to npm

Only a package maintainer should perform these steps. The package is published as the public, unscoped package `stability-sim`.

### Release checklist

1. Start from a clean, up-to-date default branch. Install exactly the locked dependencies and validate the release candidate:

   ```sh
   npm ci
   npm run check
   npm test
   npm pack --dry-run
   git status --short
   ```

   Inspect the `npm pack --dry-run` output. It should contain `package.json`, `README.md`, `LICENSE`, and the compiled files under `dist/`; it should not contain source, tests, examples, credentials, or local configuration.

2. For the first release, the version already in `package.json` can be published. For every later release, choose the appropriate semantic-version bump; this updates both package files and creates a release commit and Git tag:

   ```sh
   npm version patch
   # Or: npm version minor
   # Or: npm version major
   ```

3. Publish the release:

   ```sh
   npm publish
   ```

   `prepublishOnly` reruns type checks and tests, while `prepack` creates a clean build. `publishConfig.access` makes the package public. npm does not allow the same name and version combination to be published twice.

4. Push the release commit and tag, then verify the registry metadata:

   ```sh
   git push origin HEAD --follow-tags
   npm view stability-sim version dist-tags --json
   ```

If publication fails, do not increment the version merely to retry. Fix the cause and retry the same unpublished version. If `npm version` already created a local release commit and tag, adjust those locally before retrying; never rewrite a release tag that has already been pushed or a version that has reached npm.
