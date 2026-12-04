import mongoose, { Document, Schema, Types } from 'mongoose';

export type DevicePlatform = 'win32' | 'linux' | 'darwin';
export type DeviceArch = 'x64' | 'arm64' | 'ia32';
export type DeviceStatus = 'active' | 'deactivated' | 'revoked';

export interface IDevice extends Document {
  customerId: Types.ObjectId;
  devicePublicKey: string;
  deviceId: string;
  installationIdHash?: string;
  platform: DevicePlatform;
  architecture: DeviceArch;
  applicationVersion: string;
  deviceLabel?: string;
  activatedAt: Date;
  lastValidatedAt?: Date;
  revokedAt?: Date;
  revocationReason?: string;
  status: DeviceStatus;
  createdAt: Date;
  updatedAt: Date;
}

const deviceSchema = new Schema<IDevice>(
  {
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true,
    },
    devicePublicKey: {
      type: String,
      required: true,
      trim: true,
    },
    deviceId: {
      type: String,
      required: true,
      trim: true,
    },
    installationIdHash: {
      type: String,
      index: true,
    },
    platform: {
      type: String,
      enum: ['win32', 'linux', 'darwin'],
      required: true,
      index: true,
    },
    architecture: {
      type: String,
      enum: ['x64', 'arm64', 'ia32'],
      required: true,
    },
    applicationVersion: {
      type: String,
      required: true,
      trim: true,
      maxlength: 32,
    },
    deviceLabel: {
      type: String,
      trim: true,
      maxlength: 100,
    },
    activatedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    lastValidatedAt: {
      type: Date,
    },
    revokedAt: {
      type: Date,
    },
    revocationReason: {
      type: String,
      trim: true,
    },
    status: {
      type: String,
      enum: ['active', 'deactivated', 'revoked'],
      required: true,
      default: 'active',
      index: true,
    },
  },
  {
    timestamps: true,
    collection: 'devices',
  }
);

deviceSchema.index({ customerId: 1, deviceId: 1 }, { unique: true });
deviceSchema.index({ devicePublicKey: 1 }, { unique: true });
deviceSchema.index({ customerId: 1, status: 1 });

export const Device = mongoose.model<IDevice>('Device', deviceSchema);

