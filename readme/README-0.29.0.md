# myshell 0.29.0

Launch kit: a demo recording and winget packaging.

## New
- `assets/demo.gif` is in the README and the PyPI page. It shows an array, `<(...)`, `diffview`, `serve` and `sim` in the real app. `python tools/make_demo.py` records it again. It needs node, pyte and pillow.
- winget manifests: `packaging/winget/*.yaml` and `.github/scripts/update_winget.py`. The `Packages` workflow has a new `winget` job that saves the filled manifests as an artifact.
- `packaging/README.md` explains how to submit the first manifest to `microsoft/winget-pkgs` and how to update later releases with `wingetcreate`.

## Changed
- `serve` prints a shorter network line so it fits in 80 columns.

## Notes
- `winget install ASHQEELA.myshell` works only after the first pull request is merged by Microsoft's reviewers. That can take days.
- I could not run `winget validate` here. Run it on Windows before you submit.
