"""Tests for exact numeric string parsing and comparison boundaries."""

from __future__ import annotations

from decimal import Decimal

import pytest

from faultline_backend import (
    compare_exact_decimals,
    is_exact_decimal_string,
    is_exact_integer_string,
    parse_exact_decimal,
)


@pytest.mark.parametrize(
    "value",
    ["0", "-0", "500000", "-42", "999999999999999999999999999999999999"],
)
def test_exact_integer_strings_accepted(value: str) -> None:
    assert is_exact_integer_string(value) is True


@pytest.mark.parametrize(
    "value",
    [
        "",
        " ",
        "8.0",
        "1e5",
        "1E5",
        "+5",
        "5.",
        ".5",
        "NaN",
        "Infinity",
        "abc",
        "1 000",
        "0x10",
        "  ",
    ],
)
def test_malformed_integer_strings_rejected(value: str) -> None:
    assert is_exact_integer_string(value) is False


@pytest.mark.parametrize(
    "value",
    [
        "0",
        "-0",
        "0.0",
        "8.0",
        "0.1",
        "999999999999999999.0001",
        "7.999999999999999999",
        "-12.50",
        "10",
    ],
)
def test_exact_decimal_strings_accepted(value: str) -> None:
    assert is_exact_decimal_string(value) is True


@pytest.mark.parametrize(
    "value",
    [
        "",
        " ",
        "NaN",
        "Infinity",
        "-Infinity",
        "1e-3",
        "1E3",
        "+8.0",
        ".5",
        "8.",
        "8.0.0",
        "--8",
        "abc",
        "1,000.0",
        "0x1.0",
    ],
)
def test_malformed_decimal_strings_rejected(value: str) -> None:
    assert is_exact_decimal_string(value) is False


def test_non_strings_are_rejected_by_helpers() -> None:
    assert is_exact_integer_string(8) is False  # type: ignore[arg-type]
    assert is_exact_decimal_string(Decimal("8.0")) is False  # type: ignore[arg-type]
    assert compare_exact_decimals("8.0", None) is None  # type: ignore[arg-type]


def test_exact_decimal_parsing_does_not_use_float() -> None:
    parsed = parse_exact_decimal("0.1")
    assert parsed == Decimal("0.1")
    assert parsed is not None and parsed.as_tuple().exponent == -1
    assert parse_exact_decimal("8.00") == Decimal("8.00")
    assert parse_exact_decimal("not-a-number") is None


def test_exact_decimal_comparison_at_equality_boundaries() -> None:
    assert compare_exact_decimals("8.0", "8.00") == 0
    assert compare_exact_decimals("0", "0.000") == 0
    assert compare_exact_decimals("-0", "0") == 0
    assert compare_exact_decimals("-0.0", "0.00") == 0


def test_exact_decimal_comparison_at_high_precision_boundaries() -> None:
    assert compare_exact_decimals(
        "999999999999999999.0001", "999999999999999999.0000"
    ) == 1
    assert compare_exact_decimals(
        "999999999999999999.0000", "999999999999999999.0001"
    ) == -1
    assert compare_exact_decimals(
        "999999999999999999.0001", "999999999999999999.0001"
    ) == 0
    assert compare_exact_decimals(
        "7.999999999999999999", "8.0"
    ) == -1
    assert compare_exact_decimals("8.000000000000000001", "8.0") == 1
    # This comparison would fail with IEEE-754 double precision.
    assert compare_exact_decimals("0.3000000000000000001", "0.3") == 1
    assert compare_exact_decimals("0.3000000000000000000", "0.3") == 0


def test_exact_decimal_comparison_negative_and_huge_values() -> None:
    assert compare_exact_decimals("-2.5", "-2.50") == 0
    assert compare_exact_decimals("-2.51", "-2.5") == -1
    assert compare_exact_decimals("-0.01", "0") == -1
    huge = "9" * 200
    assert compare_exact_decimals(huge, huge + ".0") == 0
    assert compare_exact_decimals(huge + ".1", huge) == 1
    assert compare_exact_decimals(huge, huge + ".1") == -1


@pytest.mark.parametrize(
    ("left", "right"),
    [
        ("bad", "1.0"),
        ("1.0", "bad"),
        ("1e5", "100000"),
        ("NaN", "0"),
        ("", "0"),
    ],
)
def test_exact_decimal_comparison_returns_none_for_malformed_input(
    left: str, right: str
) -> None:
    assert compare_exact_decimals(left, right) is None
