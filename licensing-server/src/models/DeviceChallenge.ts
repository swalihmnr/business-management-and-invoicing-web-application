import mongoose, { Document, Schema, Types } from 'mongoose';

export interface IDeviceChallenge extends Document {
  challengeId: string;
  customerId: Types.ObjectId;
  deviceId: string;
  nonce: string;
  purpose: 'register' | 'deactivate' | 'refresh' | 'trial';
  usedAt?: Date;
  expiresAt: Date;
  createdAt: Date;
}

const deviceChallengeSchema = new Schema<IDeviceChallenge>(
  {
    challengeId: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true,
    },
    deviceId: {
      type: String,
      required: true,
      trim: true,
    },
    nonce: {
      type: String,
      required: true,
    },
    purpose: {
      type: String,
      enum: ['register', 'deactivate', 'refresh', 'trial'],
      required: true,
    },
    usedAt: {
      type: Date,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'device_challenges',
  }
);

deviceChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const DeviceChallenge = mongoose.model<IDeviceChallenge>(
  'DeviceChallenge',
  deviceChallengeSchema
);

