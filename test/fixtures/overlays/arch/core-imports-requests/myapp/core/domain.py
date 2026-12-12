import requests  # pyright: ignore[reportMissingModuleSource]


def greet(name: str) -> str:
    _ = requests
    return f"Hello, {name}!"
