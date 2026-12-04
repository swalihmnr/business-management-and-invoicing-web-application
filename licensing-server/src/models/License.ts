import mongoose, { Document, Schema, Types } from 'mongoose';

export type LicenseRevocationStatus = 'active' | 'revoked' | 'superseded';

export interface ILicense extends Document {
  licenseId: string;
  customerId: Types.ObjectId;
  deviceId: Types.ObjectId;
  subscriptionId: Types.ObjectId;
  planId: Types.ObjectId;
  licenseVersion: number;
  issuedAt: Date;
  expiresAt: Date;
  offlineUntil: Date;
  keyId: string;
  revocationStatus: LicenseRevocationStatus;
  revokedAt?: Date;
  revocationReason?: string;
  createdAt: Date;
}

const licenseSchema = new Schema<ILicense>(
  {
    licenseId: {
      type: String,
      required: true,
      trim: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true,
    },
    deviceId: {
      type: Schema.Types.ObjectId,
      ref: 'Device',
      required: true,
      index: true,
    },
    subscriptionId: {
      type: Schema.Types.ObjectId,
      ref: 'Subscription',
      required: true,
      index: true,
    },
    planId: {
      type: Schema.Types.ObjectId,
      ref: 'Plan',
      required: true,
    },
    licenseVersion: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
    issuedAt: {
      type: Date,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    offlineUntil: {
      type: Date,
      required: true,
    },
    keyId: {
      type: String,
      required: true,
      trim: true,
    },
    revocationStatus: {
      type: String,
      enum: ['active', 'revoked', 'superseded'],
      required: true,
      default: 'active',
      index: true,
    },
    revokedAt: {
      type: Date,
    },
    revocationReason: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'licenses',
  }
);

// NOTE: Never store Ed25519 private signing keys in MongoDB.
licenseSchema.index({ customerId: 1, deviceId: 1, revocationStatus: 1 });
licenseSchema.index({ licenseId: 1 }, { unique: true });

export const License = mongoose.model<ILicense>('License', licenseSchema);

