# Branches and releases

## Branches

| Branch | Holds | Changes only through |
|---|---|---|
| `dev` | the next release; the default branch | pull requests from work branches, squash-merged |
| `prod` | what has been released; every release tag is on it | pull requests from `dev` or `hotfix/*`, with a merge commit |

Both are protected (`scripts/setup_branches.sh`): no direct pushes, for admins too; the CI jobs
must pass and the branch must be up to date with its target; no force pushes or deletion. CI's
*Branch flow* job fails any pull request into `prod` that does not come from `dev` or `hotfix/*`.
Work branches are named `type/short-description` (`feature/`, `bugfix/`, `docs/`, `refactor/`,
`test/`, `chore/`), and pull request titles follow
[Conventional Commits](https://www.conventionalcommits.org), because the squash commit takes them.

## Adding a feature or a fix

```bash
git switch dev && git pull
git switch -c feature/palette-overlap
# … work, make check, add a line under ## [Unreleased] in CHANGELOG.md …
git push -u origin feature/palette-overlap
gh pr create --base dev --title "feat(compare): add a palette overlap chart"
```

When CI is green (and the review is done), squash-merge it into `dev`. GitHub deletes the branch.

## Releasing

A release is a tag `vX.Y.Z` on `prod`. Pushing the tag starts
[`release.yml`](.github/workflows/release.yml), which checks that the tag is on `prod`, the
versions and the changelog, runs the full test suite, builds the web app, a wheel and a source
archive, and publishes a GitHub Release with the changelog section as its notes. Nothing is
uploaded to PyPI.

Versions follow [SemVer](https://semver.org). While Chiaro is below 1.0, a breaking change raises
the minor version.

1. Prepare the release on a branch from an up-to-date `dev`, and run the `release-check` skill
   (or at least `make check`):

   ```bash
   git switch dev && git pull
   git switch -c chore/release-v0.1.0
   make version V=0.1.0    # pyproject.toml, src/chiaro/__init__.py, web/package.json, both lock files
   ```

2. In `CHANGELOG.md`, move the `## [Unreleased]` entries into a new `## [0.1.0] - YYYY-MM-DD`
   section, leave a fresh empty `## [Unreleased]` above it, and update the link references at the
   bottom. Mark an entry **Re-analysis required** if a tier version in `analysis/pipeline.py` was
   bumped.
3. Check, commit and open the pull request into `dev`; squash-merge it when CI is green:

   ```bash
   uv run python scripts/check_release.py v0.1.0   # versions agree, changelog section exists
   make check
   git commit -am "chore(release): v0.1.0"
   git push -u origin chore/release-v0.1.0
   gh pr create --base dev --title "chore(release): v0.1.0"
   ```

4. Open the release pull request from `dev` into `prod` and merge it **with a merge commit**
   (squashing would leave `prod` with commits `dev` does not have):

   ```bash
   gh pr create --base prod --head dev --title "chore(release): v0.1.0"
   ```

5. Tag the merge on `prod` and push the tag:

   ```bash
   git fetch origin
   git tag -a v0.1.0 origin/prod -m "Chiaro 0.1.0"
   git push origin v0.1.0
   ```

6. Watch the **Release** run in GitHub Actions. When it is green, the release page has
   `chiaro-0.1.0-py3-none-any.whl` and `chiaro-0.1.0.tar.gz`.
7. Merge `prod` back into `dev` with a merge commit, so `dev` has the release merge. Branch
   protection requires the next release pull request to be up to date with `prod`, and `dev`
   cannot be updated any other way. GitHub's "prod had recent pushes" banner points at this
   pull request:

   ```bash
   gh pr create --base dev --head prod --title "chore: merge v0.1.0 into dev"
   ```

If the run fails before the release is created, fix the problem through `dev` and `prod` again,
then move the tag: `git tag -fa v0.1.0 origin/prod -m "Chiaro 0.1.0"` and
`git push --force origin v0.1.0` (the tag has no release yet, so nothing public changes). Never
move a tag whose release exists; publish the next patch version instead.

## Hotfix

For a fix that cannot wait for the next release:

1. `git switch -c hotfix/short-description origin/prod`, fix it, raise the patch version
   (`make version V=0.1.1`) and add the `## [0.1.1]` changelog section.
2. Pull request into `prod`, merged with a merge commit, then tag `prod` as in step 5.
3. Bring the fix back into `dev` as in step 7 of a release:
   `gh pr create --base dev --head prod --title "chore: merge v0.1.1 into dev"`, merged with a
   merge commit.

## First-time setup

The repository starts empty, so the first commit is the one change that does not go through a
pull request:

```bash
git switch -c dev               # only if you are not on dev already
git add -A
git commit -m "feat: first release of Chiaro"
git push -u origin dev
scripts/setup_branches.sh       # creates prod from dev, makes dev the default, protects both
git fetch origin
git tag -a v0.0.1 origin/prod -m "Chiaro 0.0.1"
git push origin v0.0.1
```

Branch protection on a private repository needs a paid GitHub plan; on the free plan
`setup_branches.sh` reports that GitHub refused it, and the flow above then rests on habit and
on CI's *Branch flow* check alone.

## What the workflow checks

- The tag equals the version in `pyproject.toml`, `chiaro.__version__` and `web/package.json`
  (and the lock files agree), and `CHANGELOG.md` has a non-empty `## [X.Y.Z]` section
  (`scripts/check_release.py`, also covered by `tests/unit/test_release.py`).
- The same checks as pull requests (`ci.yml`): ruff, pytest with FFmpeg, vitest, typecheck, web
  build.
- The wheel contains `chiaro/api/static/index.html`. The built web app is git-ignored, so
  `pyproject.toml` lists it as a build artifact: both the source archive and the wheel carry it.

## Installing a release

```bash
uv tool install ./chiaro-0.1.0-py3-none-any.whl   # needs FFmpeg on the PATH
chiaro
```
