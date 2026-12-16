# myshell 0.27.0

More bash syntax. The compatibility suite goes from 91 to 97 of 101.

## New
- `[[ ]]`: `==` and `!=` patterns, `=~` regex, `<` `>`, `-eq` and friends, `-f -d -e -z -n`, `!`, `&&`, `||`, parentheses.
- `eval`.
- `for ((init; cond; step))`, and `++` and `--` in arithmetic.
- Blocks with pipes and redirects: `cmd | while read x; do ...; done`, `for ... done | sort`, `{ ...; } > file 2>&1`, `done < file`.

## Changed
- A pipe or redirect after `fi`, `done`, `esac` or `}` was a syntax error. It now works. Three old tests that expected the error were updated.

## Known gaps
Arrays, `declare -A` and `<(...)`. `&` after a block is still an error.
