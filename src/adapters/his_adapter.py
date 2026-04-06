"""HIS (Hospital Information System) patient data adapter.

Reads patient admission data from HIS CSV files and outputs standardized JSON format.
"""
import csv
import json
import sys
from dataclasses import dataclass, asdict
from datetime import datetime
from pathlib import Path
from typing import TextIO


@dataclass
class HISPatient:
    """Standardized HIS patient data structure."""
    patient_id: str
    name: str
    admission_date: str
    department: str
    insurance_type: str
    bed_number: str | None = None
    diagnosis: str | None = None
    attending_physician: str | None = None


def read_his_data(csv_path: str) -> list[HISPatient]:
    """Read HIS patient data from CSV file.

    Args:
        csv_path: Path to HIS patients CSV file.

    Returns:
        List of HISPatient objects.

    Raises:
        FileNotFoundError: If CSV file does not exist.
        ValueError: If CSV format is invalid.
    """
    patients: list[HISPatient] = []

    try:
        with open(csv_path, "r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                try:
                    patient = HISPatient(
                        patient_id=row["patient_id"],
                        name=row["name"],
                        admission_date=row["admission_date"],
                        department=row["department"],
                        insurance_type=row["insurance_type"],
                        bed_number=row.get("bed_number") or None,
                        diagnosis=row.get("diagnosis") or None,
                        attending_physician=row.get("attending_physician") or None,
                    )
                    patients.append(patient)
                except KeyError as e:
                    raise ValueError(f"Missing required field in HIS data: {e}")
    except FileNotFoundError:
        raise FileNotFoundError(f"HIS data file not found: {csv_path}")

    return patients


def format_datetime(dt: datetime) -> str:
    """Format datetime as ISO string."""
    return dt.strftime("%Y-%m-%d %H:%M:%S")


def output_json(patients: list[HISPatient], output_path: str | None = None) -> str:
    """Output patients data as JSON.

    Args:
        patients: List of HISPatient objects.
        output_path: Optional path to write JSON file.

    Returns:
        JSON string.
    """
    data = {
        "source": "HIS",
        "timestamp": format_datetime(datetime.now()),
        "count": len(patients),
        "patients": [asdict(p) for p in patients],
    }
    json_str = json.dumps(data, ensure_ascii=False, indent=2)

    if output_path:
        with open(output_path, "w", encoding="utf-8") as f:
            f.write(json_str)

    return json_str


def main(csv_path: str, output_path: str | None = None) -> int:
    """Main entry point for HIS adapter.

    Args:
        csv_path: Path to HIS CSV file.
        output_path: Optional path for JSON output.

    Returns:
        Exit code (0 for success, 1 for error).
    """
    try:
        patients = read_his_data(csv_path)
        output_json(patients, output_path)
        return 0
    except (FileNotFoundError, ValueError) as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main("data/his_patients.csv", "data/his_output.json"))
