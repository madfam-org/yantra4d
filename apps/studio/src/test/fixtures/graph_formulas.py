"""Write graph-formulas.json: formulas, and what the graph engine gives for each.

graphFormula.test.js checks the Studio's own evaluator against this file, so the
two cannot drift apart unseen. After a change to the engine's formulas, from the
repository root:

    python3 apps/studio/src/test/fixtures/graph_formulas.py

It runs the engine's generated Python, not a copy of its rules. A value outside a
function's domain is written "nan", an overflow "inf" or "-inf", a refusal "error".
"""
import json
import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[5]
sys.path.insert(0, str(ROOT / "apps" / "api"))
from services.engine import graph_engine  # noqa: E402

SCOPE = {"a": 7.0, "b": 2.5, "z": 0.0, "n": -3.0, "yes": True, "no": False, "min": 4.0}
HUGE = "9" * 60
INF = f"pow(10, 300) * {HUGE}"

FORMULAS = f"""
1 + 2 * 3
(1 + 2) * 3
a - b - 1
2 * a / 4
-a % 4
a % n
7.5 % 2
-7.5 % 2
1 / 3
.5 + 1.
-(-a)
+yes
!a
!z
!!a
- 0
yes + yes
yes == 1
yes == yes
yes != no
a == 7
a === 7
a !== 7
a != 8
1 < 2 < 3
3 > 2 > 1
a >= 7
a <= 6
b < a
z == -z
a && b
a && z
z || b
z || no
a > 1 && b > 1
a > 1 || 1 > 2 && 1 > 2
a > 5 ? 1 : 2
a > 9 ? 1 : a > 6 ? 2 : 3
no ? a : b
(a > 5 ? 1 : 2) * 10
yes ? yes : no
sqrt(16)
sqrt(2)
sqrt(-1)
sqrt(0)
sin(0)
sin(1)
sin(a)
cos(0)
cos(3.14159265358979)
tan(1)
tan(0.785398163397448)
asin(1)
asin(-1)
asin(1.0000001)
acos(1)
acos(-1)
acos(2)
atan(1)
atan(1000000)
atan2(1, -1)
atan2(0, 0)
atan2(-1, 0)
atan2(0, -1)
hypot(3, 4)
hypot(-3, z)
hypot(a, b)
floor(-1.5)
floor(1.999)
floor(-0.2)
ceil(1.2)
ceil(-0.5)
ceil(-1.5)
round(0.5)
round(1.5)
round(2.5)
round(3.5)
round(-0.5)
round(-1.5)
round(-2.5)
round(2.4999999)
round(2.5000001)
round(0.49999999999999994)
round(4503599627370497)
round(a / b)
abs(n)
abs(-0.5)
abs(yes)
exp(0)
exp(1)
exp(-1)
exp(709)
exp(710)
exp(-1000)
log(1)
log(10)
log(0)
log(-1)
log(exp(2))
pow(2, 10)
pow(2, 0.5)
pow(-8, 3)
pow(-8, 1 / 3)
pow(0, 0)
pow(0, -1)
pow(10, 400)
pow(2, -2)
pow(n, 2)
pow(sqrt(-1), 0)
pow(1, sqrt(-1))
min(3, 1, 2)
max(3, 1, 2)
min(a, b)
max(1, 2, 3, 4, 5, 6, 7, 8)
min(sqrt(-1), 1)
max(1, log(0))
min(yes, 2)
max(no, z)
min + 1
min(min, 9)
max (a, 1)
1 > 2 ? sqrt(-1) : 5
sqrt(-1) > 0
sqrt(-1) == sqrt(-1)
sqrt(-1) != sqrt(-1)
!sqrt(-1)
sqrt(-1) && 1
sqrt(-1) || 1
sqrt(-1) ? 1 : 2
sqrt(-1) + 1
{INF}
{INF} - {INF}
-{INF}
floor({INF})
round(-{INF})
sin({INF})
abs(-{INF})
exp({INF})
exp(-{INF})
log({INF})
sqrt({INF})
pow(1, {INF})
pow(-1, {INF})
pow(0, -{INF})
pow({INF}, 0)
hypot({INF}, sqrt(-1))
atan({INF})
({INF}) % 2
5 % ({INF})
max({INF}, 1)
max(a, 1) * 2 + min(1, a)
sqrt(pow(a, 2) + pow(b, 2)) - hypot(a, b)
cos(atan2(b, a)) * hypot(a, b)
floor(a / 2) * 2 == a ? 1 : 0
b * sin(30 * 3.141592653589793 / 180)
round(a * 10) / 10
1 / 0
1 % 0
a / z
1 > 2 ? 1 / 0 : 5
no && 1 / 0
yes || 1 / 0
sqrt(1 / 0)
1 +
(1
1)
1 2
a b
a ? 1
a ? 1 :
, 1
1, 2
()
sqrt
sqrt()
sqrt(1, 2)
sqrt(1
sqrt 1
atan2(1)
hypot(1, 2, 3)
min(1)
max(1, 2, 3, 4, 5, 6, 7, 8, 9)
min(1,)
min(,1)
foo(1)
a(1)
constructor(1)
toString
c + 1
i
'x'
"x"
a.b
a[0]
1e3
2a
a = 1
a & 1
a ^ 2
a ** 2
~a
@
$x
_x
1 : 2
? 1 : 2
\u00e9 + 1
{"1 + " * 63 + "1"}
{"1 + " * 64 + "1"}
{"1 + " * 70 + "1"}
{"-" * 74 + "a"}
{"-" * 75 + "a"}
{"-" * 76 + "a"}
{"!" * 75 + "a"}
{"!" * 76 + "a"}
{"+" * 120 + "a"}
{"(" * 60 + "a" + ")" * 60}
{"sqrt(" * 40 + "a" + ")" * 40}
{"9" * 256}
{"9" * 257}
""".strip("\n").split("\n")


def value(source: str):
    scope = graph_engine._ExprScope()
    scope.variables.update({name: f"_v_{name}" for name in SCOPE})
    names = {f"_v_{name}": number for name, number in SCOPE.items()}
    exec(graph_engine._EXPR_HELPERS + "\n\n" + graph_engine._CALL_HELPER, names)  # noqa: S102 - the engine's own code
    try:
        result = eval(scope.compile({"expr": source}, "t"), names)  # noqa: S307
    except (graph_engine.GraphError, ZeroDivisionError):
        return "error"
    if isinstance(result, bool) or math.isfinite(result):
        return result
    return str(result)


if __name__ == "__main__":
    out = Path(__file__).with_name("graph-formulas.json")
    rows = [[source, value(source)] for source in FORMULAS]
    body = ",\n".join("    " + json.dumps(row, ensure_ascii=False) for row in rows)
    out.write_text(f'{{\n  "generated_by": "apps/studio/src/test/fixtures/graph_formulas.py",\n'
                   f'  "scope": {json.dumps(SCOPE)},\n  "formulas": [\n{body}\n  ]\n}}\n', encoding="utf-8")
    print(f"{len(rows)} formulas, {sum(v == 'error' for _, v in rows)} refused")
