from myapp.core.domain import greet


def run(name: str) -> str:
    return greet(name)
