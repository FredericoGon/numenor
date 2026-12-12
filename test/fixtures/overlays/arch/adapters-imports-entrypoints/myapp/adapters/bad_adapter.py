from myapp.entrypoints.cli import run


def invoke(name: str) -> str:
    return run(name)
