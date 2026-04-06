"""Tests for insurance platform adapter."""
import json
import os
import sys
import tempfile
from pathlib import Path

import pytest

# Add src/adapters to path for imports
sys.path.insert(0, str(Path(__file__).parent.parent / "src" / "adapters"))

from insurance_platform_adapter import InsuranceStatus, read_insurance_data, output_json


class TestReadInsuranceData:
    """Test read_insurance_data function."""

    def test_read_normal_file(self):
        """Test reading a normal insurance status CSV file."""
        csv_path = Path(__file__).parent.parent / "data" / "insurance_status.csv"
        statuses = read_insurance_data(str(csv_path))

        assert len(statuses) == 50
        assert all(isinstance(s, InsuranceStatus) for s in statuses)

        # Check first status
        s = statuses[0]
        assert s.patient_id == "P000001"
        assert s.check_status == "VERIFIED"
        assert s.check_date == "2026-03-10"

    def test_read_verified_status(self):
        """Test reading insurance status with VERIFIED status."""
        csv_content = """patient_id,check_status,check_date,checker,remarks
P999001,VERIFIED,2026-04-01,王核查,资格确认"""

        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".csv", delete=False, encoding="utf-8"
        ) as f:
            f.write(csv_content)
            temp_path = f.name

        try:
            statuses = read_insurance_data(temp_path)
            assert len(statuses) == 1
            s = statuses[0]
            assert s.check_status == "VERIFIED"
            assert s.checker == "王核查"
            assert s.remarks == "资格确认"
        finally:
            os.unlink(temp_path)

    def test_read_pending_status(self):
        """Test reading insurance status with PENDING status."""
        csv_content = """patient_id,check_status,check_date,checker,remarks
P999002,PENDING,2026-04-02,,待核查"""

        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".csv", delete=False, encoding="utf-8"
        ) as f:
            f.write(csv_content)
            temp_path = f.name

        try:
            statuses = read_insurance_data(temp_path)
            assert len(statuses) == 1
            s = statuses[0]
            assert s.check_status == "PENDING"
            assert s.checker is None
            assert s.remarks == "待核查"
        finally:
            os.unlink(temp_path)

    def test_read_timeout_status(self):
        """Test reading insurance status with TIMEOUT status."""
        csv_content = """patient_id,check_status,check_date,checker,remarks
P999003,TIMEOUT,2026-04-03,,核查超时"""

        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".csv", delete=False, encoding="utf-8"
        ) as f:
            f.write(csv_content)
            temp_path = f.name

        try:
            statuses = read_insurance_data(temp_path)
            assert len(statuses) == 1
            s = statuses[0]
            assert s.check_status == "TIMEOUT"
        finally:
            os.unlink(temp_path)

    def test_read_frozen_status(self):
        """Test reading insurance status with FROZEN status."""
        csv_content = """patient_id,check_status,check_date,checker,remarks
P999004,FROZEN,2026-04-04,赵核查,存在骗保嫌疑"""

        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".csv", delete=False, encoding="utf-8"
        ) as f:
            f.write(csv_content)
            temp_path = f.name

        try:
            statuses = read_insurance_data(temp_path)
            assert len(statuses) == 1
            s = statuses[0]
            assert s.check_status == "FROZEN"
            assert s.checker == "赵核查"
            assert s.remarks == "存在骗保嫌疑"
        finally:
            os.unlink(temp_path)

    def test_read_with_missing_optional_fields(self):
        """Test reading when optional fields (checker, remarks) are empty."""
        csv_content = """patient_id,check_status,check_date,checker,remarks
P999005,VERIFIED,2026-04-05,,"""

        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".csv", delete=False, encoding="utf-8"
        ) as f:
            f.write(csv_content)
            temp_path = f.name

        try:
            statuses = read_insurance_data(temp_path)
            assert len(statuses) == 1
            s = statuses[0]
            assert s.checker is None
            assert s.remarks is None
        finally:
            os.unlink(temp_path)

    def test_read_empty_file(self):
        """Test reading an empty insurance status CSV file (header only)."""
        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".csv", delete=False, encoding="utf-8"
        ) as f:
            f.write("patient_id,check_status,check_date,checker,remarks\n")
            temp_path = f.name

        try:
            statuses = read_insurance_data(temp_path)
            assert len(statuses) == 0
        finally:
            os.unlink(temp_path)

    def test_read_nonexistent_file_raises(self):
        """Test that reading a non-existent file raises FileNotFoundError."""
        with pytest.raises(FileNotFoundError) as exc_info:
            read_insurance_data("/nonexistent/path/insurance_status.csv")
        assert "Insurance data file not found" in str(exc_info.value)

    def test_read_file_missing_required_field_raises(self):
        """Test that missing required field raises ValueError."""
        csv_content = """patient_id,check_status
P999006,VERIFIED"""

        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".csv", delete=False, encoding="utf-8"
        ) as f:
            f.write(csv_content)
            temp_path = f.name

        try:
            with pytest.raises(ValueError) as exc_info:
                read_insurance_data(temp_path)
            assert "Missing required field" in str(exc_info.value)
        finally:
            os.unlink(temp_path)


class TestOutputJSON:
    """Test output_json function."""

    def test_output_json_returns_string(self):
        """Test that output_json returns a valid JSON string."""
        statuses = [
            InsuranceStatus(
                patient_id="P999010",
                check_status="VERIFIED",
                check_date="2026-04-01",
                checker="测试核查员",
                remarks="测试备注",
            )
        ]

        json_str = output_json(statuses)

        # Verify it's valid JSON
        data = json.loads(json_str)

        # Verify structure matches Node.js expectations
        assert data["source"] == "InsurancePlatform"
        assert "timestamp" in data
        assert data["count"] == 1
        assert "statuses" in data
        assert len(data["statuses"]) == 1

        status = data["statuses"][0]
        assert status["patient_id"] == "P999010"
        assert status["check_status"] == "VERIFIED"
        assert status["check_date"] == "2026-04-01"
        assert status["checker"] == "测试核查员"
        assert status["remarks"] == "测试备注"

    def test_output_json_with_optional_none(self):
        """Test JSON output when optional fields are None."""
        statuses = [
            InsuranceStatus(
                patient_id="P999011",
                check_status="PENDING",
                check_date="2026-04-02",
            )
        ]

        json_str = output_json(statuses)
        data = json.loads(json_str)

        status = data["statuses"][0]
        assert status["checker"] is None
        assert status["remarks"] is None

    def test_output_json_writes_to_file(self):
        """Test that output_json writes to file when path provided."""
        statuses = [
            InsuranceStatus(
                patient_id="P999012",
                check_status="TIMEOUT",
                check_date="2026-04-03",
            )
        ]

        with tempfile.NamedTemporaryFile(
            mode="w", suffix=".json", delete=False, encoding="utf-8"
        ) as f:
            temp_path = f.name

        try:
            output_json(statuses, temp_path)

            with open(temp_path, "r", encoding="utf-8") as f:
                data = json.load(f)

            assert data["count"] == 1
            assert data["statuses"][0]["patient_id"] == "P999012"
        finally:
            os.unlink(temp_path)

    def test_output_json_multiple_statuses(self):
        """Test JSON output with multiple insurance statuses."""
        statuses = [
            InsuranceStatus(
                patient_id=f"P9990{i:02d}",
                check_status="VERIFIED" if i % 2 == 0 else "PENDING",
                check_date="2026-04-01",
            )
            for i in range(5)
        ]

        json_str = output_json(statuses)
        data = json.loads(json_str)

        assert data["count"] == 5
        assert len(data["statuses"]) == 5

    def test_output_json_all_status_types(self):
        """Test JSON output covers all status types."""
        statuses = [
            InsuranceStatus(patient_id="P999101", check_status="VERIFIED", check_date="2026-04-01"),
            InsuranceStatus(patient_id="P999102", check_status="PENDING", check_date="2026-04-02"),
            InsuranceStatus(patient_id="P999103", check_status="TIMEOUT", check_date="2026-04-03"),
            InsuranceStatus(patient_id="P999104", check_status="FROZEN", check_date="2026-04-04"),
        ]

        json_str = output_json(statuses)
        data = json.loads(json_str)

        result_statuses = data["statuses"]
        assert result_statuses[0]["check_status"] == "VERIFIED"
        assert result_statuses[1]["check_status"] == "PENDING"
        assert result_statuses[2]["check_status"] == "TIMEOUT"
        assert result_statuses[3]["check_status"] == "FROZEN"


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
