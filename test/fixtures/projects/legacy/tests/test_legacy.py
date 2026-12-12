from myapp.legacy import total


def test_total() -> None:
    assert total([1, 2]) == 3
