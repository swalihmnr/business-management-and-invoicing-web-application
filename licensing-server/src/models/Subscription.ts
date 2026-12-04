import mongoose, { Document, Schema, Types } from 'mongoose';

export type SubscriptionStatus =
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'expired'
  | 'cancelled'
  | 'suspended'
  | 'pending_approval'
  | 'rejected';

export interface ISubscription extends Document {
  customerId: Types.ObjectId;
  planId: Types.ObjectId;
  status: SubscriptionStatus;
  startsAt: Date;
  paidThroughAt: Date;
  nextBillingAt?: Date;
  cancelledAt?: Date;
  autoRenew: boolean;
  paymentProvider: 'razorpay' | 'manual' | 'none';
  providerSubscriptionId?: string;
  providerPlanId?: string;
  billingInterval: 'month' | 'year' | 'trial';
  graceEndsAt?: Date;
  requestNotes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const subscriptionSchema = new Schema<ISubscription>(
  {
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'Customer',
      required: true,
      index: true,
    },
    planId: {
      type: Schema.Types.ObjectId,
      ref: 'Plan',
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: [
        'trialing',
        'active',
        'past_due',
        'expired',
        'cancelled',
        'suspended',
        'pending_approval',
        'rejected',
      ],
      required: true,
      index: true,
    },
    startsAt: {
      type: Date,
      required: true,
    },
    paidThroughAt: {
      type: Date,
      required: true,
      index: true,
    },
    nextBillingAt: {
      type: Date,
    },
    cancelledAt: {
      type: Date,
    },
    autoRenew: {
      type: Boolean,
      default: true,
    },
    paymentProvider: {
      type: String,
      enum: ['razorpay', 'manual', 'none'],
      default: 'none',
    },
    providerSubscriptionId: {
      type: String,
      sparse: true,
      unique: true,
    },
    providerPlanId: {
      type: String,
    },
    billingInterval: {
      type: String,
      enum: ['month', 'year', 'trial'],
      required: true,
      default: 'month',
    },
    graceEndsAt: {
      type: Date,
    },
    requestNotes: {
      type: String,
      trim: true,
      maxlength: 500,
    },
  },
  {
    timestamps: true,
    collection: 'subscriptions',
  }
);

subscriptionSchema.index({ customerId: 1, status: 1, paidThroughAt: -1 });
subscriptionSchema.index({ status: 1, nextBillingAt: 1 });

export const Subscription = mongoose.model<ISubscription>('Subscription', subscriptionSchema);

