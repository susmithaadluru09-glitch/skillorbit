"""Shared date validation so every stored record is a real ISO date the engine can read."""

from __future__ import annotations

from datetime import date, datetime

EARLIEST_RECORD_DATE = date(2000, 1, 1)


def parse_record_date(value: str) -> date:
    """Return a validated date, or raise ValueError with a message that can be shown to the user."""
    try:
        parsed = datetime.strptime(value.strip(), "%Y-%m-%d").date()
    except ValueError:
        raise ValueError(f"date '{value}' must follow YYYY-MM-DD format.") from None
    if parsed < EARLIEST_RECORD_DATE:
        raise ValueError(f"date '{value}' is before {EARLIEST_RECORD_DATE.isoformat()}.")
    if parsed > date.today():
        raise ValueError(f"date '{value}' is in the future.")
    return parsed
