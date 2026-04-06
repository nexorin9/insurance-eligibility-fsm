"""Tests for HIS adapter."""
import json
import os
import sys
import tempfile
from pathlib import Path

import pytest

# Add src/adapters to path for imports
sys.path.insert(0, str(Path(__file__).parent.parent / "src" / "adapters"))

from his_adapter import HISPatient, read_his_data, output_json


class TestReadHISData:
    """Test read_his_data function."""

    def test_read_normal_file(self):
        """Test reading a normal HIS CSV file."""
        csv_path = Path(__file__).parent.parent / "data" / "his_patients.csv"
        patients = read_his_data(str(csv_path))

        assert len(patients) == 50
        assert all(isinstance(p, HISPatient) for p in patients)

        # Check first patient has all required fields
        p = patients[0]
        assert p.patient_id == "P000001"
        assert p.name == "黄玉珍"
        assert p.admission_date == "2026-03-09"
        assert p.department == "神经科"
        assert p.insurance_type == "自费"

    def test_read_file_with_optional_fields(self):
        """Test reading HIS CSV with optional fields populated."""
        csv_content = """patient_id,name,admission_date,department,insurance_type,bed_number,diagnosis,attending_physician
P999001,张三,2026-04-01,心内科,城镇职工基本医疗保险,301-1,高血压,李医生"""

        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".csv", delete=False, encoding="utf-8"
        ) as f:
            f.write(csv_content)
            temp_path = f.name

        try:
            patients = read_his_data(temp_path)
            assert len(patients) == 1
            p = patients[0]
            assert p.patient_id == "P999001"
            assert p.bed_number == "301-1"
            assert p.diagnosis == "高血压"
            assert p.attending_physician == "李医生"
        finally:
            os.unlink(temp_path)

    def test_read_file_with_missing_optional_fields(self):
        """Test reading HIS CSV where optional fields are empty."""
        csv_content = """patient_id,name,admission_date,department,insurance_type,bed_number,diagnosis,attending_physician
P999002,李四,2026-04-02,骨科,新型农村合作医疗,,,"""

        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".csv", delete=False, encoding="utf-8"
        ) as f:
            f.write(csv_content)
            temp_path = f.name

        try:
            patients = read_his_data(temp_path)
            assert len(patients) == 1
            p = patients[0]
            assert p.patient_id == "P999002"
            assert p.bed_number is None
            assert p.diagnosis is None
            assert p.attending_physician is None
        finally:
            os.unlink(temp_path)

    def test_read_empty_file(self):
        """Test reading an empty HIS CSV file."""
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".csv", delete=False, encoding="utf-8"
        ) as f:
            # Write only header
            f.write("patient_id,name,admission_date,department,insurance_type,bed_number,diagnosis,attending_physician\n")
            temp_path = f.name

        try:
            patients = read_his_data(temp_path)
            assert len(patients) == 0
        finally:
            os.unlink(temp_path)

    def test_read_nonexistent_file_raises(self):
        """Test that reading a non-existent file raises FileNotFoundError."""
        with pytest.raises(FileNotFoundError) as exc_info:
            read_his_data("/nonexistent/path/his_patients.csv")
        assert "HIS data file not found" in str(exc_info.value)

    def test_read_file_missing_required_field_raises(self):
        """Test that missing required field raises ValueError."""
        csv_content = """patient_id,name,admission_date,department
P999003,王五,2026-04-03,内科"""

        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".csv", delete=False, encoding="utf-8"
        ) as f:
            f.write(csv_content)
            temp_path = f.name

        try:
            with pytest.raises(ValueError) as exc_info:
                read_his_data(temp_path)
            assert "Missing required field" in str(exc_info.value)
        finally:
            os.unlink(temp_path)


class TestOutputJSON:
    """Test output_json function."""

    def test_output_json_returns_string(self):
        """Test that output_json returns a valid JSON string."""
        patients = [
            HISPatient(
                patient_id="P999010",
                name="测试患者",
                admission_date="2026-04-01",
                department="内科",
                insurance_type="城镇职工基本医疗保险",
                bed_number="101-1",
                diagnosis="测试诊断",
                attending_physician="测试医生",
            )
        ]

        json_str = output_json(patients)

        # Verify it's valid JSON
        data = json.loads(json_str)

        # Verify structure matches Node.js expectations
        assert data["source"] == "HIS"
        assert "timestamp" in data
        assert data["count"] == 1
        assert "patients" in data
        assert len(data["patients"]) == 1

        patient = data["patients"][0]
        assert patient["patient_id"] == "P999010"
        assert patient["name"] == "测试患者"
        assert patient["admission_date"] == "2026-04-01"
        assert patient["department"] == "内科"
        assert patient["insurance_type"] == "城镇职工基本医疗保险"
        assert patient["bed_number"] == "101-1"
        assert patient["diagnosis"] == "测试诊断"
        assert patient["attending_physician"] == "测试医生"

    def test_output_json_with_optional_none(self):
        """Test JSON output when optional fields are None."""
        patients = [
            HISPatient(
                patient_id="P999011",
                name="测试患者2",
                admission_date="2026-04-02",
                department="外科",
                insurance_type="自费",
            )
        ]

        json_str = output_json(patients)
        data = json.loads(json_str)

        patient = data["patients"][0]
        assert patient["bed_number"] is None
        assert patient["diagnosis"] is None
        assert patient["attending_physician"] is None

    def test_output_json_writes_to_file(self):
        """Test that output_json writes to file when path provided."""
        patients = [
            HISPatient(
                patient_id="P999012",
                name="测试患者3",
                admission_date="2026-04-03",
                department="儿科",
                insurance_type="新型农村合作医疗",
            )
        ]

        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".json", delete=False, encoding="utf-8"
        ) as f:
            temp_path = f.name

        try:
            output_json(patients, temp_path)

            with open(temp_path, "r", encoding="utf-8") as f:
                data = json.load(f)

            assert data["count"] == 1
            assert data["patients"][0]["patient_id"] == "P999012"
        finally:
            os.unlink(temp_path)

    def test_output_json_multiple_patients(self):
        """Test JSON output with multiple patients."""
        patients = [
            HISPatient(
                patient_id=f"P9990{i:02d}",
                name=f"患者{i}",
                admission_date="2026-04-01",
                department="内科",
                insurance_type="城镇职工基本医疗保险",
            )
            for i in range(5)
        ]

        json_str = output_json(patients)
        data = json.loads(json_str)

        assert data["count"] == 5
        assert len(data["patients"]) == 5
        assert data["patients"][0]["patient_id"] == "P999000"
        assert data["patients"][4]["patient_id"] == "P999004"


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
