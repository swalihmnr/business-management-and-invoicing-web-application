import mongoose, { Document, Schema } from 'mongoose';
import { env } from '../config/environment';

export interface ILicensingSettings extends Document {
  key: 'global';
  defaultTrialDays: number;
  defaultMaxDevices: number;
  maxTrialsPerInstallation: number;
  maxOfflineLeaseDays: number;
  onlineRevalidationHours: number;
  razorpayEnabled: boolean;
  updatedAt: Date;
}

const licensingSettingsSchema = new Schema<ILicensingSettings>(
  {
    key: {
      type: String,
      enum: ['global'],
      default: 'global',
      unique: true,
    },
    defaultTrialDays: {
      type: Number,
      required: true,
      min: 1,
      max: 90,
      default: () => env.DEFAULT_TRIAL_DAYS,
    },
    defaultMaxDevices: {
      type: Number,
      required: true,
      min: 1,
      max: 100,
      default: () => env.DEFAULT_MAX_DEVICES,
    },
    maxTrialsPerInstallation: {
      type: Number,
      required: true,
      min: 1,
      max: 10,
      default: 1,
    },
    maxOfflineLeaseDays: {
      type: Number,
      required: true,
      min: 1,
      max: 30,
      default: () => env.MAX_OFFLINE_LEASE_DAYS,
    },
    onlineRevalidationHours: {
      type: Number,
      required: true,
      min: 1,
      max: 168,
      default: () => env.ONLINE_REVALIDATION_HOURS,
    },
    razorpayEnabled: {
      type: Boolean,
      required: true,
      default: false,
    },
  },
  {
    timestamps: { createdAt: false, updatedAt: true },
    collection: 'licensing_settings',
  }
);

export const LicensingSettings = mongoose.model<ILicensingSettings>(
  'LicensingSettings',
  licensingSettingsSchema
);

export async function getGlobalSettings(): Promise<{
  defaultTrialDays: number;
  defaultMaxDevices: number;
  maxTrialsPerInstallation: number;
  maxOfflineLeaseDays: number;
  onlineRevalidationHours: number;
  razorpayEnabled: boolean;
}> {
  const doc = await LicensingSettings.findOne({ key: 'global' }).lean().exec();
  if (doc) {
    return {
      defaultTrialDays: doc.defaultTrialDays,
      defaultMaxDevices: doc.defaultMaxDevices,
      maxTrialsPerInstallation: doc.maxTrialsPerInstallation,
      maxOfflineLeaseDays: doc.maxOfflineLeaseDays,
      onlineRevalidationHours: doc.onlineRevalidationHours,
      razorpayEnabled: Boolean(doc.razorpayEnabled),
    };
  }
  return {
    defaultTrialDays: env.DEFAULT_TRIAL_DAYS,
    defaultMaxDevices: env.DEFAULT_MAX_DEVICES,
    maxTrialsPerInstallation: 1,
    maxOfflineLeaseDays: env.MAX_OFFLINE_LEASE_DAYS,
    onlineRevalidationHours: env.ONLINE_REVALIDATION_HOURS,
    razorpayEnabled: false,
  };
}

