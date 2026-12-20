from conftest import unix_only

pytestmark = unix_only


def out(run_cli, script):
    return run_cli(["-c", script]).out


class TestIndexed:
    def test_literal_and_elements(self, run_cli):
        assert out(run_cli, "a=(x y z); echo ${a[1]} ${#a[@]} ${a[-1]}") == "y 3 z\n"

    def test_quoted_words_stay_whole(self, run_cli):
        assert out(run_cli, 'a=("a b" c); for i in "${a[@]}"; do echo "[$i]"; done') == "[a b]\n[c]\n"

    def test_star_joins_and_at_splits(self, run_cli):
        assert out(run_cli, 'a=(x y); printf "[%s]" "${a[*]}"; printf "[%s]" "${a[@]}"; echo') == "[x y][x][y]\n"

    def test_append_and_set_by_index(self, run_cli):
        assert out(run_cli, "a=(x); a+=(y z); a[5]=q; echo ${#a[@]} ${!a[@]}") == "4 0 1 2 5\n"

    def test_slice_and_replace(self, run_cli):
        assert out(run_cli, "a=(foo bar baz); echo ${a[@]:1:2} ${a[@]/a/A}") == "bar baz foo bAr bAz\n"

    def test_unset_element_and_whole(self, run_cli):
        assert out(run_cli, "a=(a b c); unset a[1]; echo ${#a[@]}; unset a; echo ${#a[@]}") == "2\n0\n"

    def test_scalar_is_element_zero(self, run_cli):
        assert out(run_cli, "a=(x y); echo $a; a=z; echo ${a[0]} ${#a[@]}") == "x\nz 2\n"

    def test_plain_variable_becomes_array(self, run_cli):
        assert out(run_cli, "a=one; a[1]=two; echo ${a[@]}") == "one two\n"

    def test_index_is_arithmetic(self, run_cli):
        assert out(run_cli, "a=(x y z); i=2; echo ${a[i]} ${a[i-1]} ${a[$i]}") == "z y z\n"

    def test_empty_array_makes_no_words(self, run_cli):
        assert out(run_cli, 'a=(); for i in "${a[@]}"; do echo no; done; echo ${#a[@]}') == "0\n"

    def test_glob_and_substitution_in_literal(self, run_cli):
        assert out(run_cli, "touch f1 f2; a=(f* $(echo p q)); echo ${#a[@]}") == "4\n"

    def test_copy_and_extend(self, run_cli):
        assert out(run_cli, 'a=(1 2); b=("${a[@]}" 3); echo ${b[@]}') == "1 2 3\n"

    def test_prefix_and_suffix_stay_with_first_and_last(self, run_cli):
        assert out(run_cli, 'a=(x y); echo "<${a[@]}>"') == "<x y>\n"

    def test_in_function_local(self, run_cli):
        assert out(run_cli, "f() { local -a x=(1 2 3); echo ${#x[@]}; }; f") == "3\n"


class TestAssociative:
    def test_set_and_get(self, run_cli):
        assert out(run_cli, 'declare -A m; m[a]=1; m["b c"]=2; echo ${m[a]} ${m[b c]} ${#m[@]}') == "1 2 2\n"

    def test_literal_with_keys(self, run_cli):
        assert out(run_cli, "declare -A m=([x]=1 [y]=2); echo ${m[x]}${m[y]}") == "12\n"

    def test_keys_and_values(self, run_cli):
        assert out(run_cli, "declare -A m; m[k]=v; echo ${!m[@]} ${m[@]}") == "k v\n"

    def test_variable_key(self, run_cli):
        assert out(run_cli, "declare -A m; k=one; m[$k]=1; echo ${m[one]}") == "1\n"


class TestMisc:
    def test_declare_p(self, run_cli):
        assert out(run_cli, "a=(x y); declare -p a") == 'declare -a a=([0]="x" [1]="y")\n'

    def test_string_append(self, run_cli):
        assert out(run_cli, "x=ab; x+=cd; echo $x") == "abcd\n"

    def test_bad_index_is_an_error(self, run_cli):
        assert run_cli(["-c", "a=(x); echo ${a[1+]}"]).code != 0


class TestProcessSubstitution:
    def test_cat_and_diff(self, run_cli):
        assert out(run_cli, "cat <(echo hi); diff <(echo a) <(echo a) && echo same") == "hi\nsame\n"

    def test_keeps_the_last_newline(self, run_cli):
        assert out(run_cli, "wc -c < <(printf 'ab\\n')").strip() == "3"

    def test_file_is_removed_at_exit(self, run_cli):
        p = out(run_cli, "echo <(true)").strip()
        import os
        assert p.startswith(os.sep) and not os.path.exists(p)
