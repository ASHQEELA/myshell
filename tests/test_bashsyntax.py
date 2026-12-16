from conftest import unix_only

pytestmark = unix_only


def out(run_cli, script):
    return run_cli(["-c", script]).out


class TestDoubleBracket:
    def test_pattern_and_logic(self, run_cli):
        assert out(run_cli, 'x=abc; [[ $x == a* && -n $x ]] && echo yes; [[ $x != a* ]] || echo no') == "yes\nno\n"

    def test_no_splitting_or_globbing(self, run_cli):
        assert out(run_cli, 'touch a1 a2; x="a b"; [[ $x == "a b" ]] && echo one; [[ a1 == a* ]] && echo glob') == "one\nglob\n"

    def test_regex_numbers_files_not(self, run_cli):
        s = '[[ abc123 =~ [0-9]+ ]] && echo re; [[ 5 -gt 3 ]] && echo gt; [[ ! -e nofile ]] && echo gone; [[ ( 1 -eq 2 ) || 3 -eq 3 ]] && echo grp'
        assert out(run_cli, s) == "re\ngt\ngone\ngrp\n"

    def test_missing_close(self, run_cli):
        assert run_cli(["-c", "[[ a == a"]).code == 2


class TestEval:
    def test_runs_joined_words(self, run_cli):
        assert out(run_cli, 'c="echo a; echo b"; eval $c; eval "x=5"; echo $x') == "a\nb\n5\n"

    def test_empty_is_ok(self, run_cli):
        assert run_cli(["-c", "eval"]).code == 0


class TestCStyleFor:
    def test_counts(self, run_cli):
        assert out(run_cli, "for ((i=0;i<6;i+=2)); do echo $i; done") == "0\n2\n4\n"

    def test_empty_parts_and_break(self, run_cli):
        assert out(run_cli, "for ((;;)); do echo once; break; done") == "once\n"

    def test_continue_runs_the_step(self, run_cli):
        assert out(run_cli, "for ((i=0;i<4;i++)); do [ $i = 1 ] && continue; echo $i; done") == "0\n2\n3\n"


class TestIncrement:
    def test_pre_and_post(self, run_cli):
        assert out(run_cli, "i=5; echo $((i++)) $i $((++i)) $((i--)) $i $((--i))") == "5 6 7 7 6 5\n"


class TestBlocksInPipes:
    def test_pipe_into_while(self, run_cli):
        assert out(run_cli, 'printf "a\\nb\\n" | while read x; do echo "got $x"; done') == "got a\ngot b\n"

    def test_loop_into_pipe(self, run_cli):
        assert out(run_cli, "for i in 3 1 2; do echo $i; done | sort") == "1\n2\n3\n"

    def test_pipe_body_runs_in_a_subshell(self, run_cli):
        assert out(run_cli, 'n=0; printf "1\\n2\\n" | while read x; do n=$((n+x)); done; echo n=$n') == "n=0\n"

    def test_group_redirect_keeps_the_shell(self, run_cli):
        assert out(run_cli, "{ echo a; x=7; } > f; cat f; echo $x") == "a\n7\n"

    def test_group_both_streams(self, run_cli):
        assert out(run_cli, "{ echo out; ls nope; } > f 2>&1; wc -l < f").strip() == "2"  # macOS pads wc

    def test_loop_with_input_redirect(self, run_cli):
        assert out(run_cli, 'printf "x\\ny\\n" > in; while read l; do echo "r:$l"; done < in') == "r:x\nr:y\n"
