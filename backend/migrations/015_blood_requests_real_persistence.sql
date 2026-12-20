ALTER TABLE blood_requests ALTER COLUMN hospital_id DROP NOT NULL;
ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS requester_id VARCHAR(255);
ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS patient_name VARCHAR(255);
ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS location JSONB;
ALTER TABLE blood_requests ADD COLUMN IF NOT EXISTS fulfilled_by_hospital_id VARCHAR(255);
