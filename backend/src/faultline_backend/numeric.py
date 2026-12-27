"""Exact numeric string helpers for the policy DSL.

Numeric literals and assertion values are kept as strings in the public
contract and converted with :class:`decimal.Decimal` only for exact
comparisons. No binary floating-point conversion is used.
"""

from __future__ import annotations

from decimal import Decimal, InvalidOperation
import re

EXACT_INTEGER_PATTERN = re.compile(r"^-?\d+$")
EXACT_DECIMAL_PATTERN = re.compile(r"^-?\d+(?:\.\d+)?$")


def is_exact_integer_string(value: str) -> bool:
    """Return True when *value* is an exact integer string."""

    if not isinstance(value, str):
        return False
    return EXACT_INTEGER_PATTERN.fullmatch(value.strip()) is not None


def is_exact_decimal_string(value: str) -> bool:
    """Return True when *value* is an exact decimal string."""

    if not isinstance(value, str):
        return False
    return EXACT_DECIMAL_PATTERN.fullmatch(value.strip()) is not None


def parse_exact_decimal(value: str) -> Decimal | None:
    """Parse an exact decimal string without floating-point loss."""

    if not is_exact_decimal_string(value):
        return None
    try:
        return Decimal(value.strip())
    except InvalidOperation:  # defensive; the regex already excludes bad forms
        return None


def compare_exact_decimals(left: str, right: str) -> int | None:
    """Compare two exact decimal strings.

    Returns ``-1`` when left < right, ``0`` when equal, ``1`` when
    left > right, or ``None`` when either string is malformed. The raw
    strings are preserved by the DSL; comparison uses exact Decimal values,
    so ``"8.0"`` and ``"8.00"`` compare equal.
    """

    decimal_left = parse_exact_decimal(left)
    decimal_right = parse_exact_decimal(right)
    if decimal_left is None or decimal_right is None:
        return None
    if decimal_left < decimal_right:
        return -1
    if decimal_left > decimal_right:
        return 1
    return 0
