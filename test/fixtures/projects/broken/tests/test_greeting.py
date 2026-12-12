from myapp.greeting import greet


def test_greet() -> None:
    assert greet("world") == "Goodbye, world!"
