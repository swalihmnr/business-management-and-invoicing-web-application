import mongoose, { Document, Schema } from 'mongoose';

export type OtpPurpose = 'password_reset' | 'register';

export interface IPasswordResetOtp extends Document {
  customerId?: mongoose.Types.ObjectId;
  email: string;
  purpose: OtpPurpose;
  otpHash: string;
  resetTokenHash?: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: Date;
  resendAvailableAt: Date;
  verifiedAt?: Date;
  consumedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const passwordResetOtpSchema = new Schema<IPasswordResetOtp>(
  {
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'Customer',
      required: false,
      index: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
      index: true,
    },
    purpose: {
      type: String,
      enum: ['password_reset', 'register'],
      default: 'password_reset',
      index: true,
    },
    otpHash: {
      type: String,
      required: true,
    },
    resetTokenHash: {
      type: String,
    },
    attempts: {
      type: Number,
      default: 0,
    },
    maxAttempts: {
      type: Number,
      default: 5,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: true,
    },
    resendAvailableAt: {
      type: Date,
      required: true,
    },
    verifiedAt: {
      type: Date,
    },
    consumedAt: {
      type: Date,
    },
  },
  {
    timestamps: true,
    collection: 'password_reset_otps',
  }
);

passwordResetOtpSchema.index({ email: 1, purpose: 1, consumedAt: 1, expiresAt: -1 });

export const PasswordResetOtp = mongoose.model<IPasswordResetOtp>(
  'PasswordResetOtp',
  passwordResetOtpSchema
);

