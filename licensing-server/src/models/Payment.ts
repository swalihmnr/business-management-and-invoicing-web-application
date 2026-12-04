import mongoose, { Document, Schema, Types } from 'mongoose';

export type PaymentStatus = 'created' | 'authorized' | 'captured' | 'failed' | 'refunded';

export interface IPayment extends Document {
  customerId: Types.ObjectId;
  subscriptionId: Types.ObjectId;
  provider: 'razorpay' | 'manual';
  providerPaymentId: string;
  providerSubscriptionId?: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  paidAt?: Date;
  refundedAt?: Date;
  failureReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const paymentSchema = new Schema<IPayment>(
  {
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true,
    },
    subscriptionId: {
      type: Schema.Types.ObjectId,
      ref: 'Subscription',
      required: true,
      index: true,
    },
    provider: {
      type: String,
      enum: ['razorpay', 'manual'],
      required: true,
      default: 'razorpay',
    },
    providerPaymentId: {
      type: String,
      required: true,
      trim: true,
    },
    providerSubscriptionId: {
      type: String,
      trim: true,
      index: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0,
    },
    currency: {
      type: String,
      required: true,
      uppercase: true,
      default: 'INR',
      minlength: 3,
      maxlength: 3,
    },
    status: {
      type: String,
      enum: ['created', 'authorized', 'captured', 'failed', 'refunded'],
      required: true,
      index: true,
    },
    paidAt: {
      type: Date,
    },
    refundedAt: {
      type: Date,
    },
    failureReason: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
    collection: 'payments',
  }
);

paymentSchema.index({ provider: 1, providerPaymentId: 1 }, { unique: true });
paymentSchema.index({ customerId: 1, createdAt: -1 });
paymentSchema.index({ status: 1, paidAt: -1 });

export const Payment = mongoose.model<IPayment>('Payment', paymentSchema);

