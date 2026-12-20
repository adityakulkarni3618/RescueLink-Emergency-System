const { DataTypes } = require('sequelize');

module.exports = (sequelize) => {
  const BloodRequest = sequelize.define('BloodRequest', {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true
    },
    hospital_id: {
      type: DataTypes.UUID,
      allowNull: true
    },
    requester_id: {
      type: DataTypes.STRING,
      allowNull: true
    },
    patient_name: {
      type: DataTypes.STRING,
      allowNull: true
    },
    blood_type: {
      type: DataTypes.STRING,
      allowNull: false
    },
    units: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1
    },
    location: {
      type: DataTypes.JSON,
      allowNull: true
    },
    fulfilled_by_hospital_id: {
      type: DataTypes.STRING,
      allowNull: true
    },
    status: {
      type: DataTypes.STRING,
      defaultValue: 'pending' // pending, fulfilled, cancelled
    },
    urgency: {
      type: DataTypes.STRING,
      defaultValue: 'routine' // routine, urgent, stat
    }
  }, {
    tableName: 'blood_requests',
    timestamps: true
  });

  return BloodRequest;
};
