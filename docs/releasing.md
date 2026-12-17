# Releasing

A release is made by GitHub Actions from a tag. The file that users download is always called `Transmission-<version>.elf`.

1. Make sure `main` is green (the workflows **Build** and **Tests**).
2. Write the notes: in `CHANGELOG.md` the heading `## [<version>]` (no date: the date of a release is on its GitHub Releases page) with the
   list of changes under it (this text becomes the notes of the release; `scripts/release-notes.sh <version>` prints it, and the release fails
   if it is empty). **The notes of every version end with a `### Install` line — `[How to install](https://github.com/freefelt/Transmission-PS5#-install)`**
   (it is part of the GitHub release notes). Every bullet is one line (no wrapped lines). While the current version has no tag yet, new changes
   are added to its section and `VERSION` stays; it is raised only after the version has been tagged.
3. Set the version in the `VERSION` file (for example `0.1`) and commit both files.
4. Tag the commit with the version itself (no `v` in front) and push the tag:
   ```sh
   git tag 0.1
   git push origin 0.1
   ```
5. Push the tag together with the branch (`git push --atomic origin main 0.1`) or alone: Build and Tests skip a branch push whose commit already has a tag, so nothing runs twice. The workflow **Release** then: checks that the tag equals the content of `VERSION` and that the changelog has the notes; runs **all** the test suites and
   the page tests (about 45 minutes); builds the payload (the import check is part of the build); and publishes the release with
   `Transmission-<version>.elf`, `Transmission-<version>.elf.sha256` and the notes.

The "Releases → latest" link of the README always points to the newest release. Releases are not marked as pre-releases on purpose: GitHub's "latest" ignores pre-releases.

6. After the release is published, the last job of the workflow (`catalog`) runs `scripts/update-catalog.sh` and commits the new version, file URL, date and SHA-256 to `payloads.json` on the default branch (commit `chore: payloads.json for <version>` by github-actions; Build and Tests ignore this file). `payloads.json` is the custom repository for Payload Manager: `https://raw.githubusercontent.com/<owner>/Transmission-PS5/main/payloads.json`. Nothing to do by hand.

**If the release fails** (a test failed, a typo in the tag): fix the problem on `main`, delete the tag (`git push origin :refs/tags/0.1` and `git tag -d 0.1`), delete the
half-made release on the Releases page if it exists, and tag again. Run the **Tests** workflow by hand ("Run workflow", "full") at any time to check the whole set without a release.

The `VERSION` file holds the version that is being prepared. Raise the second number (`0.2`, `0.3`, ...; no third number) only after the current version has been tagged and published; until then new changes go into the same `CHANGELOG.md` section.
