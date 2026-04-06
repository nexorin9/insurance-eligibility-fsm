#!/usr/bin/env python3
"""Main entry point for Python data adapters.

Reads HIS and insurance platform data, merges them, and outputs unified JSON.
Supports both separate and combined output modes.

Usage:
    python adapter_main.py --input <path> --output <path> [--type his|insurance|both]
    python adapter_main.py --input data/his_patients.csv --output data/combined.json --type both
"""
import argparse
import json
import sys
from datetime import datetime
from pathlib import Path

from config import Config
from his_adapter import read_his_data, output_json as output_his_json
from insurance_platform_adapter import read_insurance_data, output_json as output_insurance_json


def format_datetime(dt: datetime) -> str:
    """Format datetime as ISO string."""
    return dt.strftime("%Y-%m-%d %H:%M:%S")


def merge_patient_data(his_path: str, insurance_path: str) -> dict:
    """Merge HIS and insurance platform data.

    Args:
        his_path: Path to HIS CSV file.
        insurance_path: Path to insurance status CSV file.

    Returns:
        Merged data dictionary.
    """
    his_patients = read_his_data(his_path)
    insurance_statuses = read_insurance_data(insurance_path)

    # Create lookup for insurance status by patient_id
    status_lookup = {s.patient_id: s for s in insurance_statuses}

    # Merge data
    merged_patients = []
    for patient in his_patients:
        patient_dict = {
            "patient_id": patient.patient_id,
            "name": patient.name,
            "admission_date": patient.admission_date,
            "department": patient.department,
            "insurance_type": patient.insurance_type,
            "bed_number": patient.bed_number,
            "diagnosis": patient.diagnosis,
            "attending_physician": patient.attending_physician,
        }

        # Add insurance status if available
        if patient.patient_id in status_lookup:
            ins = status_lookup[patient.patient_id]
            patient_dict["insurance_status"] = ins.check_status
            patient_dict["insurance_check_date"] = ins.check_date
            patient_dict["insurance_checker"] = ins.checker
            patient_dict["insurance_remarks"] = ins.remarks
        else:
            patient_dict["insurance_status"] = "UNKNOWN"
            patient_dict["insurance_check_date"] = None
            patient_dict["insurance_checker"] = None
            patient_dict["insurance_remarks"] = None

        merged_patients.append(patient_dict)

    return {
        "source": "Merged",
        "timestamp": format_datetime(datetime.now()),
        "count": len(merged_patients),
        "patients": merged_patients,
    }


def main() -> int:
    """Main entry point."""
    parser = argparse.ArgumentParser(
        description="Python data adapter for HIS and insurance platform data"
    )
    parser.add_argument(
        "--input", "-i",
        help="Input CSV file path (for his or insurance type)",
        metavar="PATH"
    )
    parser.add_argument(
        "--output", "-o",
        help="Output JSON file path",
        metavar="PATH"
    )
    parser.add_argument(
        "--type", "-t",
        choices=["his", "insurance", "both"],
        default="both",
        help="Type of data to process (default: both)"
    )
    parser.add_argument(
        "--config", "-c",
        help="Path to configuration YAML file",
        metavar="PATH"
    )

    args = parser.parse_args()

    # Load configuration
    config = Config(args.config) if args.config else Config()

    # Determine data directory
    data_dir = Path(config.get("data_dir", "data"))
    output_path = args.output

    try:
        if args.type == "his":
            if not args.input:
                args.input = str(data_dir / config.get("his_data_file", "his_patients.csv"))
            patients = read_his_data(args.input)
            output_his_json(patients, output_path)
            print(f"Successfully processed {len(patients)} HIS patient records")

        elif args.type == "insurance":
            if not args.input:
                args.input = str(data_dir / config.get("insurance_data_file", "insurance_status.csv"))
            statuses = read_insurance_data(args.input)
            output_insurance_json(statuses, output_path)
            print(f"Successfully processed {len(statuses)} insurance status records")

        elif args.type == "both":
            his_path = args.input or str(data_dir / config.get("his_data_file", "his_patients.csv"))
            insurance_path = str(data_dir / config.get("insurance_data_file", "insurance_status.csv"))
            merged = merge_patient_data(his_path, insurance_path)
            json_str = json.dumps(merged, ensure_ascii=False, indent=2)
            if output_path:
                with open(output_path, "w", encoding="utf-8") as f:
                    f.write(json_str)
            print(f"Successfully merged {merged['count']} patient records")

        return 0

    except (FileNotFoundError, ValueError) as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
