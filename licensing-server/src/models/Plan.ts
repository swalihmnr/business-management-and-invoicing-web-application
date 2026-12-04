import mongoose, { Document, Schema } from 'mongoose';

export type BillingInterval = 'month' | 'year' | 'trial';

export interface PlanFeatures {
  maxInvoices: number; // -1 means unlimited
  advancedReports: boolean;
  customTemplates: boolean;
  multipleUsers: boolean;
  maxDevices: number;
}

export interface IPlan extends Document {
  code: string;
  name: string;
  description: string;
  monthlyPrice: number;
  annualPrice: number;
  currency: string;
  billingInterval: BillingInterval;
  features: PlanFeatures;
  isActive: boolean;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

const planFeaturesSchema = new Schema<PlanFeatures>(
  {
    maxInvoices: {
      type: Number,
      required: true,
      min: -1,
    },
    advancedReports: {
      type: Boolean,
      required: true,
      default: false,
    },
    customTemplates: {
      type: Boolean,
      required: true,
      default: false,
    },
    multipleUsers: {
      type: Boolean,
      required: true,
      default: false,
    },
    maxDevices: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
  },
  { _id: false }
);

const planSchema = new Schema<IPlan>(
  {
    code: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      match: /^[a-z0-9_-]{2,40}$/,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    description: {
      type: String,
      required: true,
      trim: true,
      maxlength: 500,
    },
    monthlyPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    annualPrice: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
      default: 'INR',
      minlength: 3,
      maxlength: 3,
    },
    billingInterval: {
      type: String,
      enum: ['month', 'year', 'trial'],
      required: true,
      default: 'month',
    },
    features: {
      type: planFeaturesSchema,
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
    version: {
      type: Number,
      required: true,
      min: 1,
      default: 1,
    },
  },
  {
    timestamps: true,
    collection: 'plans',
  }
);

planSchema.index({ code: 1 }, { unique: true });
planSchema.index({ isActive: 1, monthlyPrice: 1 });

export const Plan = mongoose.model<IPlan>('Plan', planSchema);

