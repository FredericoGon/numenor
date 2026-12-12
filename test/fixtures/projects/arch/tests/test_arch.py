from myapp.entrypoints.cli import run


def test_run() -> None:
    assert run("world") == "Hello, world!"
