"""Checks short Python answers without ever executing them as real Python.

The code is parsed into its syntax tree and walked by a small evaluator that knows only plain data, loops,
functions and a short list of safe built-ins. It has no access to files, imports or attributes, and it
stops after a fixed amount of work. The same trees give the edit distance between two submissions.
"""

from __future__ import annotations

import ast
import operator
from typing import Any

MAX_SOURCE = 3000
MAX_STEPS = 60_000
MAX_NODES = 2000
MAX_DEPTH = 30


class CodeError(Exception):
    """A problem in the student's code, worded so it can be shown to them."""


class _Break(Exception): ...
class _Continue(Exception): ...


class _Return(Exception):
    def __init__(self, value: Any) -> None:
        self.value = value


def _safe_range(*args: Any) -> range:
    r = range(*args)
    if len(r) > MAX_NODES:
        raise CodeError("That range is too long for this exercise.")
    return r


_BUILTINS: dict[str, Any] = {
    "len": len, "sum": sum, "min": min, "max": max, "abs": abs, "round": round, "range": _safe_range, "int": int, "float": float,
    "str": str, "bool": bool, "list": list, "dict": dict, "set": set, "tuple": tuple, "sorted": sorted, "any": any, "all": all,
    "enumerate": lambda *a: list(enumerate(*a)), "zip": lambda *a: list(zip(*a)),
}
_METHODS: dict[type, set[str]] = {
    list: {"append", "pop", "insert", "extend", "index", "count", "copy", "sort", "remove"},
    dict: {"get", "items", "keys", "values", "pop", "setdefault", "copy"},
    set: {"add", "discard", "remove", "copy"},
    str: {"lower", "upper", "strip", "split", "startswith", "endswith", "count", "find", "isdigit", "isalpha", "join"},
    tuple: {"index", "count"},
}
_BINARY = {
    ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod,
}
_COMPARE = {
    ast.Eq: operator.eq, ast.NotEq: operator.ne, ast.Lt: operator.lt, ast.LtE: operator.le, ast.Gt: operator.gt,
    ast.GtE: operator.ge, ast.In: lambda a, b: a in b, ast.NotIn: lambda a, b: a not in b,
    ast.Is: operator.is_, ast.IsNot: operator.is_not,
}
_UNARY = {ast.USub: operator.neg, ast.UAdd: operator.pos, ast.Not: operator.not_}


class _Runner:
    def __init__(self) -> None:
        self.steps = 0
        self.depth = 0
        self.functions: dict[str, ast.FunctionDef] = {}

    def spend(self, amount: int = 1) -> None:
        self.steps += amount
        if self.steps > MAX_STEPS:
            raise CodeError("Your code ran for too long. Check that every loop can end.")

    def weigh(self, value: Any) -> Any:
        """Count what a value holds, including repeats, so nothing can grow or nest without limit."""
        stack, seen = [value], 0
        while stack:
            item = stack.pop()
            seen += 1
            if isinstance(item, (str, int)) and not isinstance(item, bool):
                seen += len(item) // 20 if isinstance(item, str) else item.bit_length() // 64
            elif isinstance(item, dict):
                stack.extend(item.keys())
                stack.extend(item.values())
            elif isinstance(item, (list, tuple, set, type({}.keys()), type({}.values()), type({}.items()))):
                stack.extend(item)
            if seen + len(stack) > MAX_NODES:
                raise CodeError("A value grew too large for this exercise.")
        self.spend(seen)
        return value

    # Statements
    def block(self, body: list[ast.stmt], env: dict[str, Any]) -> None:
        for node in body:
            self.spend()
            handler = getattr(self, f"do_{type(node).__name__}", None)
            if handler is None:
                raise CodeError(f"Line {node.lineno}: this exercise doesn't support that kind of statement.")
            handler(node, env)

    def do_Pass(self, node, env): ...
    def do_Break(self, node, env): raise _Break
    def do_Continue(self, node, env): raise _Continue
    def do_Expr(self, node, env): self.ev(node.value, env)
    def do_Return(self, node, env): raise _Return(self.ev(node.value, env) if node.value else None)
    def do_If(self, node, env): self.block(node.body if self.ev(node.test, env) else node.orelse, env)

    def do_Assign(self, node, env):
        value = self.ev(node.value, env)
        for target in node.targets:
            self.assign(target, value, env)

    def do_AugAssign(self, node, env):
        value = self.binary(node.op, self.ev(node.target, env), self.ev(node.value, env))
        self.assign(node.target, value, env)

    def do_For(self, node, env):
        source = self.ev(node.iter, env)
        self.weigh(source if not isinstance(source, range) else 0)
        for item in list(source):
            self.spend()
            self.assign(node.target, item, env)
            try:
                self.block(node.body, env)
            except _Break:
                return
            except _Continue:
                continue
        self.block(node.orelse, env)

    def do_While(self, node, env):
        while self.ev(node.test, env):
            self.spend()
            try:
                self.block(node.body, env)
            except _Break:
                return
            except _Continue:
                continue
        self.block(node.orelse, env)

    def assign(self, target, value, env):
        if isinstance(target, ast.Name):
            env[target.id] = value
        elif isinstance(target, (ast.Tuple, ast.List)):
            values = list(self.weigh(value))
            if len(values) != len(target.elts) or any(isinstance(t, ast.Starred) for t in target.elts):
                raise CodeError(f"Line {target.lineno}: the number of names and values doesn't match.")
            for t, v in zip(target.elts, values):
                self.assign(t, v, env)
        elif isinstance(target, ast.Subscript) and not isinstance(target.slice, ast.Slice):
            box = self.ev(target.value, env)
            box[self.ev(target.slice, env)] = value
            self.weigh(box)
        else:
            raise CodeError(f"Line {target.lineno}: this exercise doesn't support that kind of assignment.")

    # Expressions
    def ev(self, node: ast.expr, env: dict[str, Any]) -> Any:
        self.spend()
        handler = getattr(self, f"ev_{type(node).__name__}", None)
        if handler is None:
            raise CodeError(f"Line {node.lineno}: this exercise doesn't support that kind of expression.")
        return handler(node, env)

    def ev_Constant(self, node, env): return self.weigh(node.value)
    def ev_List(self, node, env): return self.weigh([self.ev(e, env) for e in node.elts])
    def ev_Tuple(self, node, env): return self.weigh(tuple(self.ev(e, env) for e in node.elts))
    def ev_Set(self, node, env): return self.weigh({self.ev(e, env) for e in node.elts})
    def ev_IfExp(self, node, env): return self.ev(node.body if self.ev(node.test, env) else node.orelse, env)
    def ev_UnaryOp(self, node, env): return _UNARY[type(node.op)](self.ev(node.operand, env))
    def ev_BinOp(self, node, env): return self.binary(node.op, self.ev(node.left, env), self.ev(node.right, env))

    def ev_Dict(self, node, env):
        if None in node.keys:
            raise CodeError(f"Line {node.lineno}: this exercise doesn't support ** here.")
        return self.weigh({self.ev(k, env): self.ev(v, env) for k, v in zip(node.keys, node.values)})

    def ev_Name(self, node, env):
        if node.id in env:
            return env[node.id]
        raise CodeError(f"Line {node.lineno}: the name '{node.id}' isn't defined.")

    def ev_BoolOp(self, node, env):
        wanted = isinstance(node.op, ast.Or)
        value = None
        for part in node.values:
            value = self.ev(part, env)
            if bool(value) == wanted:
                break
        return value

    def ev_Compare(self, node, env):
        left = self.weigh(self.ev(node.left, env))
        for op, part in zip(node.ops, node.comparators):
            right = self.weigh(self.ev(part, env))
            if not _COMPARE[type(op)](left, right):
                return False
            left = right
        return True

    def ev_Subscript(self, node, env):
        box = self.ev(node.value, env)
        if isinstance(node.slice, ast.Slice):
            parts = [self.ev(p, env) if p else None for p in (node.slice.lower, node.slice.upper, node.slice.step)]
            return self.weigh(box[slice(*parts)])
        return box[self.ev(node.slice, env)]

    def ev_ListComp(self, node, env):
        out: list[Any] = []
        self.comprehend(node.generators, dict(env), lambda e: out.append(self.ev(node.elt, e)))
        return self.weigh(out)

    ev_GeneratorExp = ev_ListComp

    def ev_DictComp(self, node, env):
        out: dict[Any, Any] = {}

        def put(e):
            out[self.ev(node.key, e)] = self.ev(node.value, e)

        self.comprehend(node.generators, dict(env), put)
        return self.weigh(out)

    def comprehend(self, generators, env, emit):
        if not generators:
            emit(env)
            return
        first, *rest = generators
        for item in list(self.ev(first.iter, env)):
            self.spend()
            self.assign(first.target, item, env)
            if all(self.ev(test, env) for test in first.ifs):
                self.comprehend(rest, env, emit)

    def ev_Call(self, node, env):
        if any(isinstance(a, ast.Starred) for a in node.args):
            raise CodeError(f"Line {node.lineno}: this exercise doesn't support * in a call.")
        if isinstance(node.func, ast.Name) and node.func.id in self.functions and not node.keywords:
            return self.call(node.func.id, [self.ev(a, env) for a in node.args])
        if isinstance(node.func, ast.Name) and node.func.id in _BUILTINS and node.func.id not in env:
            if any(k.arg not in ("reverse", "default") for k in node.keywords):
                raise CodeError(f"Line {node.lineno}: this exercise doesn't support that option of {node.func.id}().")
            function = _BUILTINS[node.func.id]
            box = None
        elif isinstance(node.func, ast.Attribute):
            box = self.ev(node.func.value, env)
            if node.func.attr not in _METHODS.get(type(box), ()):
                raise CodeError(f"Line {node.lineno}: .{node.func.attr}() isn't available in this exercise.")
            function = getattr(box, node.func.attr)
        else:
            raise CodeError(f"Line {node.lineno}: that function isn't available in this exercise.")
        args = [self.weigh(self.ev(a, env)) for a in node.args]
        options = {k.arg: self.weigh(self.ev(k.value, env)) for k in node.keywords}
        if box is not None:
            self.weigh(box)
        # Joining repeats the separator, so its size is known only by multiplying.
        if isinstance(node.func, ast.Attribute) and node.func.attr == "join" and args:
            self.spend(len(box) * len(args[0]) // 20)
        result = function(*args, **options)
        if box is not None:
            self.weigh(box)
        return self.weigh(result) if not isinstance(result, range) else result

    def binary(self, op, left, right):
        function = _BINARY.get(type(op))
        if function is None:
            raise CodeError("This exercise doesn't support that operator.")
        if isinstance(op, ast.Mod) and isinstance(left, str):
            raise CodeError("This exercise doesn't support % on text.")
        if isinstance(op, ast.Mult):
            for a, b in ((left, right), (right, left)):
                if isinstance(a, (str, list, tuple)) and isinstance(b, int) and len(a) * b > MAX_NODES:
                    raise CodeError("A value grew too large for this exercise.")
        return self.weigh(function(left, right))

    def call(self, name: str, args: list[Any]) -> Any:
        node = self.functions[name]
        names = [a.arg for a in node.args.args]
        if len(names) != len(args) or node.args.vararg or node.args.kwarg or node.args.kwonlyargs or node.args.defaults:
            raise CodeError(f"{name}() should take exactly the inputs the question names.")
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise CodeError("Your function calls itself too many times. Check when it stops.")
        try:
            self.block(node.body, dict(zip(names, args)))
        except _Return as done:
            return done.value
        finally:
            self.depth -= 1
        return None


def _parse(source: str) -> ast.Module:
    if len(source) > MAX_SOURCE:
        raise CodeError(f"Keep your answer under {MAX_SOURCE} characters.")
    try:
        return ast.parse(source)
    except SyntaxError as exc:
        raise CodeError(f"Line {exc.lineno or 1}: Python can't read this. Check the brackets, colons and indentation.") from None
    except (ValueError, RecursionError, MemoryError):
        raise CodeError("Python can't read this code.") from None


def _copy(value: Any) -> Any:
    if isinstance(value, dict):
        return {k: _copy(v) for k, v in value.items()}
    return [_copy(v) for v in value] if isinstance(value, list) else value


def check_code(source: str, function: str, tests: list[tuple[list[Any], Any]]) -> tuple[bool, str]:
    """Return whether the code passes every test, with one sentence about the first problem."""
    try:
        tree = _parse(source)
        functions = {}
        for node in tree.body:
            if not isinstance(node, ast.FunctionDef) or node.decorator_list:
                raise CodeError(f"Line {node.lineno}: put all your code inside {function}().")
            functions[node.name] = node
        if function not in functions:
            raise CodeError(f"Name your function {function}.")
        for args, expected in tests:
            runner = _Runner()
            runner.functions = functions
            result = runner.call(function, _copy(args))
            shown = ", ".join(repr(a) for a in args)
            if type(result) is not type(expected) or runner.weigh(result) != expected:
                return False, f"{function}({shown}) should give {expected!r}, but yours gave {str(result)[:80]!r}." if isinstance(
                    result, str
                ) else f"{function}({shown}) should give {expected!r}, but yours gave {repr(result)[:80]}."
    except CodeError as exc:
        return False, str(exc)
    except (_Break, _Continue):
        return False, "break and continue only work inside a loop."
    except RecursionError:
        return False, "That code is nested too deeply."
    except ZeroDivisionError:
        return False, "Your code divides by zero for one of the tests. Is there an empty list to handle?"
    except (TypeError, ValueError, KeyError, IndexError, AttributeError, OverflowError) as exc:
        return False, f"Your code stopped with {type(exc).__name__} on one of the tests."
    return True, "All tests passed."


def _tokens(source: str) -> list[str] | None:
    try:
        tree = _parse(source)
    except CodeError:
        return None
    out = []
    for node in ast.walk(tree):
        name = getattr(node, "id", None) or getattr(node, "arg", None) or getattr(node, "attr", None)
        value = repr(node.value) if isinstance(node, ast.Constant) else ""
        if not isinstance(node, (ast.Load, ast.Store)):
            out.append(f"{type(node).__name__}:{name or value}")
    return out[:400]


def edit_distance(before: str, after: str) -> float | None:
    """How much of the syntax tree changed between two submissions, from 0 (nothing) to 1 (everything)."""
    a, b = _tokens(before), _tokens(after)
    if not a or not b:
        return None
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        previous, row[0] = row[0], i
        for j, y in enumerate(b, 1):
            previous, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, previous + (x != y))
    return row[-1] / max(len(a), len(b))
