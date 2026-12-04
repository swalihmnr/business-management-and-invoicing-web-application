import mongoose, { Document, Schema, Types } from 'mongoose';

export type TrialStatus = 'active' | 'expired' | 'converted' | 'revoked';
export type TrialEligibilityStatus = 'eligible' | 'used' | 'ineligible_abuse';

export interface ITrial extends Document {
  customerId: Types.ObjectId;
  status: TrialStatus;
  startedAt: Date;
  expiresAt: Date;
  activationDeviceId: Types.ObjectId;
  installationIdHash?: string;
  eligibilityStatus: TrialEligibilityStatus;
  durationDays: number;
  revokedAt?: Date;
  revocationReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const trialSchema = new Schema<ITrial>(
  {
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
    },
    status: {
      type: String,
      enum: ['active', 'expired', 'converted', 'revoked'],
      required: true,
      default: 'active',
      index: true,
    },
    startedAt: {
      type: Date,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    activationDeviceId: {
      type: Schema.Types.ObjectId,
      ref: 'Device',
      required: true,
    },
    installationIdHash: {
      type: String,
      index: true,
    },
    eligibilityStatus: {
      type: String,
      enum: ['eligible', 'used', 'ineligible_abuse'],
      required: true,
      default: 'used',
    },
    durationDays: {
      type: Number,
      required: true,
      min: 1,
      default: 7,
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
    timestamps: true,
    collection: 'trials',
  }
);

// Enforce at most one trial record per customer by default
trialSchema.index({ customerId: 1 }, { unique: true });
trialSchema.index({ status: 1, expiresAt: 1 });

export const Trial = mongoose.model<ITrial>('Trial', trialSchema);

