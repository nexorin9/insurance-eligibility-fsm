#!/usr/bin/env python3
"""Generate simulated HIS patient data.

Generates 50 patient records with realistic hospital data including:
- Different departments (内科, 外科, 儿科, 妇产科, 骨科, 神经科, 心内科, 呼吸科, 消化科, 肿瘤科)
- Different insurance types (城镇职工基本医疗保险, 城镇居民基本医疗保险, 新型农村合作医疗, 自费)
- Varying admission dates (from 7 days ago to 30 days ago)
- Realistic Chinese names

Usage:
    python generate_his_data.py
"""

import csv
import random
import sys
from datetime import datetime, timedelta
from pathlib import Path


# Chinese surnames and given names for realistic name generation
SURNAMES = [
    "王", "李", "张", "刘", "陈", "杨", "黄", "赵", "周", "吴",
    "徐", "孙", "马", "朱", "胡", "郭", "何", "高", "林", "罗"
]

GIVEN_NAMES = [
    "伟", "芳", "娜", "敏", "静", "丽", "强", "磊", "军", "洋",
    "勇", "艳", "杰", "涛", "明", "超", "秀英", "桂英", "丹", "萍",
    "华", "红", "玉兰", "玉珍", "莉", "兰", "秀兰", "秀珍", "英", "敏敏"
]

DEPARTMENTS = [
    "内科", "外科", "儿科", "妇产科", "骨科",
    "神经科", "心内科", "呼吸科", "消化科", "肿瘤科"
]

INSURANCE_TYPES = [
    "城镇职工基本医疗保险",
    "城镇居民基本医疗保险",
    "新型农村合作医疗",
    "自费"
]

DIAGNOSES = [
    "急性上呼吸道感染", "支气管肺炎", "胃炎", "消化性溃疡", "高血压",
    "冠心病", "糖尿病", "急性阑尾炎", "胆囊炎", "输尿管结石",
    "正常分娩", "剖宫产", "新生儿黄疸", "骨折", "脑梗死",
    "脑出血", "肺癌", "胃癌", "乳腺癌", "宫颈癌"
]

PHYSICIANS = [
    "张医生", "李医生", "王医生", "刘医生", "陈医生",
    "杨医生", "赵医生", "黄医生", "周医生", "吴医生"
]


def generate_name() -> str:
    """Generate a realistic Chinese name."""
    surname = random.choice(SURNAMES)
    given = random.choice(GIVEN_NAMES)
    return surname + given


def generate_patient_id(index: int) -> str:
    """Generate patient ID in format P followed by 6 digits."""
    return f"P{index:06d}"


def generate_admission_date() -> str:
    """Generate admission date between 7 and 30 days ago."""
    days_ago = random.randint(7, 30)
    admission_date = datetime.now() - timedelta(days=days_ago)
    return admission_date.strftime("%Y-%m-%d")


def generate_bed_number(department: str) -> str:
    """Generate bed number based on department."""
    floor = random.randint(1, 5)
    room = random.randint(1, 20)
    bed = random.randint(1, 4)
    return f"{floor}{room:02d}-{bed}"


def generate_his_patients(count: int = 50) -> list[dict]:
    """Generate simulated HIS patient data.

    Args:
        count: Number of patients to generate.

    Returns:
        List of patient dictionaries.
    """
    patients = []

    for i in range(1, count + 1):
        patient = {
            "patient_id": generate_patient_id(i),
            "name": generate_name(),
            "admission_date": generate_admission_date(),
            "department": random.choice(DEPARTMENTS),
            "insurance_type": random.choice(INSURANCE_TYPES),
            "bed_number": generate_bed_number(""),
            "diagnosis": random.choice(DIAGNOSES),
            "attending_physician": random.choice(PHYSICIANS)
        }
        patients.append(patient)

    return patients


def write_csv(patients: list[dict], output_path: str) -> None:
    """Write patients to CSV file.

    Args:
        patients: List of patient dictionaries.
        output_path: Path to output CSV file.
    """
    fieldnames = [
        "patient_id", "name", "admission_date", "department",
        "insurance_type", "bed_number", "diagnosis", "attending_physician"
    ]

    with open(output_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(patients)

    print(f"Generated {len(patients)} patient records to {output_path}")


def main() -> int:
    """Main entry point."""
    # Determine output path
    script_dir = Path(__file__).parent
    output_path = script_dir / "his_patients.csv"

    # Generate data
    patients = generate_his_patients(50)

    # Write to CSV
    write_csv(patients, str(output_path))

    # Print sample data
    print("\nSample data (first 3 records):")
    for patient in patients[:3]:
        print(f"  {patient['patient_id']}: {patient['name']}, "
              f"{patient['department']}, {patient['admission_date']}")

    return 0


if __name__ == "__main__":
    sys.exit(main())