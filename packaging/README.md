# Packaging files

These files let people install myshell with Scoop and winget (Windows) and Homebrew (macOS and Linux).
The `Packages` workflow in `.github/workflows/packages.yml` updates both on every release.
You do not edit the version or the hashes by hand.

| Folder | Template for | Written by the workflow |
| --- | --- | --- |
| `scoop/myshell.json` | The Scoop bucket `ASHQEELA/scoop-bucket` | The version, download link and hash |
| `winget/*.yaml` | The three winget manifests for `microsoft/winget-pkgs` | The version, download link, hash and release date. Saved as a workflow artifact |
| `homebrew/myshell-py.rb` | The Homebrew tap `ASHQEELA/homebrew-tap` | The PyPI link and hash, and the dependency blocks |

## One-time setup

1. Create two public repositories on GitHub: `scoop-bucket` and `homebrew-tap`. Add a README to each so they are not empty.
2. Create a fine-grained token at github.com/settings/personal-access-tokens:
   - Repository access: only `scoop-bucket` and `homebrew-tap`.
   - Permissions: Contents, read and write.
3. In the myshell repository open Settings, Secrets and variables, Actions. Add a repository secret named `PACKAGES_TOKEN` with the token.

## What happens on each release

1. You push a tag such as `v0.6.1`.
2. `Release` publishes to PyPI. `Executables` builds the single files and attaches them to the release with `SHA256SUMS.txt`.
3. When `Executables` finishes, `Packages` starts.
   - Scoop: it writes `bucket/myshell.json` in `scoop-bucket` with the new version and the hash of `myshell-windows.exe`.
   - Homebrew: it waits until the version is on PyPI, writes `Formula/myshell-py.rb` in `homebrew-tap`, fills in the dependencies from PyPI, installs the formula and runs its test. It pushes only when the test passes.

To run it again for a tag, open Actions, choose `Packages`, click Run workflow and type the tag.

## winget

winget has no bucket of your own. Manifests go to the public repository `microsoft/winget-pkgs` as a pull request, and Microsoft's bots check them.

1. After a release, open the `Packages` run and download the artifact `winget-manifests-X.Y.Z`.
2. First time: install `wingetcreate` (`winget install wingetcreate`) or fork `microsoft/winget-pkgs`. Copy the three files to `manifests/a/ASHQEELA/myshell/X.Y.Z/`. Check them with `winget validate --manifest <folder>` and `winget install --manifest <folder>` on Windows, then open the pull request.
3. Later releases: `wingetcreate update ASHQEELA.myshell --version X.Y.Z --urls https://github.com/ASHQEELA/myshell/releases/download/vX.Y.Z/myshell-windows.exe --submit`.

Until the first pull request is merged, `winget install ASHQEELA.myshell` does not work. The installer type is `portable`, so winget puts `myshell` on the PATH.

## Install lines for users

- Scoop: `scoop bucket add ashqeela https://github.com/ASHQEELA/scoop-bucket` then `scoop install myshell`
- Homebrew: `brew install ASHQEELA/tap/myshell-py`
- winget, after the first manifest is merged: `winget install ASHQEELA.myshell`

The single-file builds contain Python. The full-screen app still needs Node.js 20 or newer on the computer.
Without Node.js the single file starts the plain prompt.
