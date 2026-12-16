# Releasing

Releases are built by the GitHub Actions workflow in `.github/workflows/release.yml`. A pushed tag whose name starts with `v` triggers a build and creates a draft GitHub release with generated release notes and `dist/dvb-home-assistant.js` attached. The draft must be reviewed and published manually.

## Release steps

1. Update the package version and lockfile to the same semantic version. For example:

   ```powershell
   npm version 1.2.1 --no-git-tag-version
   ```

   Replace `1.2.1` with the intended version. The `--no-git-tag-version` option updates `package.json` and `package-lock.json` without creating a commit or tag.
2. Run the project tests:

   ```powershell
   npm ci
   npm test
   ```

3. Commit and push the version changes along with any other release changes. Ensure the release commit is on the intended remote branch before tagging it.
4. Create and push an annotated version tag pointing at that commit:

   ```powershell
   git tag -a v1.2.1 -m "v1.2.1"
   git push origin v1.2.1
   ```

   Keep the tag version in sync with the package version, including the `v` prefix on the tag.
5. In GitHub Actions, confirm the **Build & Release** workflow completes successfully. Review the generated draft release and attached JavaScript bundle, then publish the release.
