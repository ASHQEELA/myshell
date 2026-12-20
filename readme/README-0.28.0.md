# myshell 0.28.0

Arrays and process substitution. The bash suite is now 122 scripts and all match.

## New
- Indexed arrays: `a=(x y z)`, `a[2]=v`, `a+=(w)`, `${a[1]}`, `${a[-1]}`, `"${a[@]}"`, `${a[*]}`, `${#a[@]}`, `${!a[@]}`, `${a[@]:1:2}`, `${a[@]/x/y}`, `unset a[1]`.
- Associative arrays: `declare -A m`, `m[key]=v`, `declare -A m=([x]=1)`, `${m[key]}`, `${!m[@]}`.
- `declare` and `typeset` with `-a -A -x -p`. `local -a` and `local -A`.
- `x+=text`.
- `<(command)` where a file name goes: `diff <(sort a) <(sort b)`, `wc -l < <(cmd)`.

## Notes
- `<(command)` runs the command to the end first and hands over a temp file. A command that never ends will hang.
- `$((a[1]))` inside arithmetic and `read -a` are not supported yet.
- `set -u` does not flag a missing array element yet.
