# Packaging files

These files let people install myshell with their system's package manager.
Each one needs a published release first. Replace `ASHQEELA/PyShell` with your GitHub repository.

| Folder | For | What to fill in |
| --- | --- | --- |
| `scoop/myshell.json` | Scoop on Windows | The `hash` of `myshell-windows.exe` |
| `winget/` | winget on Windows | The `InstallerSha256`, then submit to `microsoft/winget-pkgs` |
| `homebrew/myshell-py.rb` | Homebrew | The `sha256` of the PyPI source file, then run `brew update-python-resources` |

## Steps for each release

1. Push a tag such as `v0.6.0`. The `Executables` workflow builds `myshell-windows.exe`, `myshell-macos` and `myshell-linux`, and attaches them to the release, together with a `SHA256SUMS.txt` file.
2. Copy the hash for each file from `SHA256SUMS.txt` into the files here.
3. Scoop: put `scoop/myshell.json` in a bucket repository, or run `scoop install` with the raw file link.
4. winget: open a pull request on `microsoft/winget-pkgs` with the three files in `winget/`. The `wingetcreate` tool does this for you: `wingetcreate update Ashiq.Myshell --version 0.6.0 --urls URL --submit`.
5. Homebrew: put the formula in a tap repository named `homebrew-tap`. People then run `brew install OWNER/tap/myshell-py`.

The single-file builds contain Python. The full-screen app still needs Node.js 20 or newer on the computer.
Without Node.js the single file starts the plain prompt.
