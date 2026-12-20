"""Indexed and associative arrays: a=(x y), a[2]=z, a+=(w), ${a[1]}, ${a[@]}, ${#a[@]}, ${!a[@]}."""
import re
from typing import Dict, List, Optional, Tuple, Union

from .errors import ShellError
from .lexer import WORD, Token, lex
from .state import ShellState

Key = Union[int, str]

SUBSCRIPTED = re.compile(r"(!|#)?([A-Za-z_][A-Za-z0-9_]*)\[([^\]]+)\](.*)", re.DOTALL)
ALL_FIELDS = re.compile(r"\$\{(!?)([A-Za-z_][A-Za-z0-9_]*)\[@\]\}")


def is_array_token(tok: Token) -> bool:
    return len(tok.parts) == 1 and tok.parts[0][1] == "array"


def clean_key(text: str) -> str:
    """m["k"] and m['k'] name the key k."""
    text = text.strip()
    if len(text) >= 2 and text[0] == text[-1] and text[0] in "\"'":
        return text[1:-1]
    return text


def make_key(state: ShellState, name: str, sub: str) -> Key:
    from .expand import arithmetic, expand_vars
    if name in state.assoc:
        return expand_vars(clean_key(sub), state)
    try:
        key = int(arithmetic(sub.strip(), state))
    except ValueError:
        raise ShellError(f"{sub}: bad array subscript")
    if key < 0:
        arr = state.arrays.get(name, {})
        key += (max(arr) + 1) if arr else 0
    return key


def ordered(arr: Dict[Key, str]) -> List[Key]:
    keys = list(arr)
    if keys and all(isinstance(k, int) for k in keys):
        return sorted(keys)
    return keys


def entries(state: ShellState, name: str) -> Dict[Key, str]:
    """The elements of an array. A plain variable counts as an array of one."""
    if name in state.arrays:
        return state.arrays[name]
    value = state.get_variable(name)
    return {0: value} if value is not None else {}


def values_of(state: ShellState, name: str) -> List[str]:
    arr = entries(state, name)
    return [arr[k] for k in ordered(arr)]


def keys_of(state: ShellState, name: str) -> List[str]:
    return [str(k) for k in ordered(entries(state, name))]


def all_elements(state: ShellState, bang: str, name: str, rest: str) -> List[str]:
    """The words of ${a[@]}, ${!a[@]}, ${a[@]:1:2} and ${a[@]/x/y}."""
    from .expand import param_expansion
    items = keys_of(state, name) if bang else values_of(state, name)
    if not rest:
        return items
    if re.fullmatch(r":\s*-?\d+(:\s*-?\d+)?", rest):
        parts = rest[1:].split(":")
        start = int(parts[0])
        if start < 0:
            start = max(0, len(items) + start)
        if len(parts) == 1:
            return items[start:]
        length = int(parts[1])
        return items[start:start + length] if length >= 0 else items[start:length]
    out = []
    for item in items:  # any other operator applies to each element
        state.variables["__array_item"] = item
        try:
            out.append(param_expansion("__array_item" + rest, state))
        finally:
            state.variables.pop("__array_item", None)
    return out


def expand_subscripted(body: str, state: ShellState) -> Optional[str]:
    """${a[i]}, ${a[@]}, ${#a[@]} and friends as one string. None when body is not one of them."""
    m = SUBSCRIPTED.fullmatch(body)
    if not m:
        return None
    prefix, name, sub, rest = m.group(1) or "", m.group(2), m.group(3), m.group(4)
    if sub in ("@", "*"):
        if prefix == "#":
            return str(len(entries(state, name))) if not rest else None
        return " ".join(all_elements(state, prefix, name, rest))
    if prefix == "!":
        return None
    from .expand import param_expansion
    key = make_key(state, name, sub)
    value = entries(state, name).get(key)
    if prefix == "#":
        return str(len(value or ""))
    if not rest:
        return value if value is not None else ""
    state.variables["__array_item"] = value if value is not None else ""
    try:
        return param_expansion("__array_item" + rest, state)
    finally:
        state.variables.pop("__array_item", None)


def literal_items(inner: str, state: ShellState) -> List[Tuple[Optional[str], str]]:
    """The words of ( ... ) as (key, value). The key is None for a plain word."""
    from .expand import expand_value, expand_word
    items: List[Tuple[Optional[str], str]] = []
    for tok in lex(inner):
        if tok.kind != WORD:
            raise ShellError("syntax error in array assignment")
        first, mode = tok.parts[0]
        m = re.match(r"\[([^\]]+)\]=(.*)", first, re.DOTALL) if mode == "plain" else None
        if m:
            rest = ([(m.group(2), "plain")] if m.group(2) else []) + tok.parts[1:]
            items.append((clean_key(m.group(1)), expand_value(Token(WORD, rest), state)))
        else:
            items.extend((None, v) for v in expand_word(tok, state))
    return items


def to_array(state: ShellState, name: str) -> Dict[Key, str]:
    """The array called name. A plain variable becomes element 0."""
    arr = state.arrays.get(name)
    if arr is None:
        arr = {}
        scalar = state.variables.pop(name, None)
        if scalar is not None:
            arr[0] = scalar
        state.arrays[name] = arr
    return arr


def assign(state: ShellState, name: str, sub: Optional[str], append: bool, tok: Token) -> None:
    from .expand import arithmetic, expand_value
    if is_array_token(tok):
        items = literal_items(tok.parts[0][0], state)
        old = state.arrays.get(name, {}) if append else {}
        arr: Dict[Key, str] = dict(old)
        if name in state.assoc:
            pending: Optional[str] = None
            for key, value in items:
                if key is not None:
                    arr[key] = value
                elif pending is None:
                    pending = value
                else:
                    arr[pending] = value
                    pending = None
        else:
            idx = (max(arr) + 1) if arr else 0
            for key, value in items:
                if key is not None:
                    idx = int(arithmetic(key, state))
                arr[idx] = value
                idx += 1
        state.variables.pop(name, None)
        state.arrays[name] = arr
        return
    if sub is not None:
        arr = to_array(state, name)
        key = make_key(state, name, sub)
        value = expand_value(tok, state)
        arr[key] = (arr.get(key, "") + value) if append else value
        return
    value = expand_value(tok, state)
    if append:
        from .expand import lookup
        value = (lookup(name, state) or "") + value
    state.set_variable(name, value)


def unset_element(state: ShellState, name: str, sub: str) -> None:
    arr = state.arrays.get(name)
    if arr is not None:
        arr.pop(make_key(state, name, sub), None)


def declare_array(state: ShellState, name: str, assoc: bool) -> None:
    if assoc:
        state.assoc.add(name)
    arr = to_array(state, name)
    if assoc and arr and all(isinstance(k, int) for k in arr):
        state.arrays[name] = {str(k): v for k, v in arr.items()}
