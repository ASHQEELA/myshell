# Packaging files

These files let people install myshell with Scoop (Windows) and Homebrew (macOS and Linux).
The `Packages` workflow in `.github/workflows/packages.yml` updates both on every release.
You do not edit the version or the hashes by hand.

| Folder | Template for | Written by the workflow |
| --- | --- | --- |
| `scoop/myshell.json` | The Scoop bucket `ASHQEELA/scoop-bucket` | The version, download link and hash |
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
   - Homebrew: it waits until the version is on PyPI, writes `Formula/myshell-py.rb` in `homebrew-tap`, fills in the dependencies with `brew update-python-resources`, installs the formula and runs its test. It pushes only when the test passes.

To run it again for a tag, open Actions, choose `Packages`, click Run workflow and type the tag.

## Install lines for users

- Scoop: `scoop bucket add ashqeela https://github.com/ASHQEELA/scoop-bucket` then `scoop install myshell`
- Homebrew: `brew install ASHQEELA/tap/myshell-py`

The single-file builds contain Python. The full-screen app still needs Node.js 20 or newer on the computer.
Without Node.js the single file starts the plain prompt.
