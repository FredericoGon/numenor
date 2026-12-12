from legacy_pkg.calc import double
from myapp.old_util import wrap
from run_task import task_label


def greet(name: str) -> str:
    _ = (double(1), wrap(name), task_label())
    return f"Hello, {name}!"
