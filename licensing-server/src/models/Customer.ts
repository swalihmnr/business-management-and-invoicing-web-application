import mongoose, { Document, Schema } from 'mongoose';

export type AccountStatus = 'pending_verification' | 'active' | 'suspended' | 'deleted';
export type CustomerRole = 'customer' | 'admin' | 'super_admin';

export interface ICustomer extends Document {
  name: string;
  email: string;
  passwordHash?: string;
  externalAuthRef?: string;
  emailVerified: boolean;
  emailVerificationTokenHash?: string;
  emailVerificationExpiresAt?: Date;
  accountStatus: AccountStatus;
  suspensionReason?: string;
  suspendedAt?: Date;
  role: CustomerRole;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const customerSchema = new Schema<ICustomer>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 120,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: {
      type: String,
      select: false,
    },
    externalAuthRef: {
      type: String,
      trim: true,
      sparse: true,
    },
    emailVerified: {
      type: Boolean,
      default: false,
      index: true,
    },
    emailVerificationTokenHash: {
      type: String,
      select: false,
    },
    emailVerificationExpiresAt: {
      type: Date,
      select: false,
    },
    accountStatus: {
      type: String,
      enum: ['pending_verification', 'active', 'suspended', 'deleted'],
      default: 'pending_verification',
      index: true,
    },
    suspensionReason: {
      type: String,
      maxlength: 500,
    },
    suspendedAt: {
      type: Date,
    },
    role: {
      type: String,
      enum: ['customer', 'admin', 'super_admin'],
      default: 'customer',
      index: true,
    },
    lastLoginAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
    collection: 'customers',
  }
);

customerSchema.index({ email: 1 }, { unique: true });
customerSchema.index({ accountStatus: 1, createdAt: -1 });

export const Customer = mongoose.model<ICustomer>('Customer', customerSchema);

