"""Insurance platform data adapter.

Reads insurance verification status data from CSV files and outputs standardized JSON format.
"""
import csv
import json
import sys
from dataclasses import dataclass, asdict
from datetime import datetime
from pathlib import Path
from typing import TextIO


@dataclass
class InsuranceStatus:
    """Standardized insurance verification status structure."""
    patient_id: str
    check_status: str  # VERIFIED, PENDING, TIMEOUT, FROZEN
    check_date: str
    checker: str | None = None
    remarks: str | None = None


def read_insurance_data(csv_path: str) -> list[InsuranceStatus]:
    """Read insurance verification status from CSV file.

    Args:
        csv_path: Path to insurance status CSV file.

    Returns:
        List of InsuranceStatus objects.

    Raises:
        FileNotFoundError: If CSV file does not exist.
        ValueError: If CSV format is invalid.
    """
    statuses: list[InsuranceStatus] = []

    try:
        with open(csv_path, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                try:
                    status = InsuranceStatus(
                        patient_id=row["patient_id"],
                        check_status=row["check_status"],
                        check_date=row["check_date"],
                        checker=row.get("checker") or None,
                        remarks=row.get("remarks") or None,
                    )
                    statuses.append(status)
                except KeyError as e:
                    raise ValueError(f"Missing required field in insurance data: {e}")
    except FileNotFoundError:
        raise FileNotFoundError(f"Insurance data file not found: {csv_path}")

    return statuses


def format_datetime(dt: datetime) -> str:
    """Format datetime as ISO string."""
    return dt.strftime("%Y-%m-%d %H:%M:%S")


def output_json(statuses: list[InsuranceStatus], output_path: str | None = None) -> str:
    """Output insurance status data as JSON.

    Args:
        statuses: List of InsuranceStatus objects.
        output_path: Optional path to write JSON file.

    Returns:
        JSON string.
    """
    data = {
        "source": "InsurancePlatform",
        "timestamp": format_datetime(datetime.now()),
        "count": len(statuses),
        "statuses": [asdict(s) for s in statuses],
    }
    json_str = json.dumps(data, ensure_ascii=False, indent=2)

    if output_path:
        with open(output_path, "w", encoding="utf-8") as f:
            f.write(json_str)

    return json_str


def main(csv_path: str, output_path: str | None = None) -> int:
    """Main entry point for insurance platform adapter.

    Args:
        csv_path: Path to insurance status CSV file.
        output_path: Optional path for JSON output.

    Returns:
        Exit code (0 for success, 1 for error).
    """
    try:
        statuses = read_insurance_data(csv_path)
        output_json(statuses, output_path)
        return 0
    except (FileNotFoundError, ValueError) as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main("data/insurance_status.csv", "data/insurance_output.json"))
