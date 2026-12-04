import mongoose, { Document, Schema } from 'mongoose';

export type WebhookProcessingStatus = 'received' | 'processed' | 'failed' | 'ignored';

export interface IWebhookEvent extends Document {
  provider: 'razorpay';
  providerEventId: string;
  eventType: string;
  processingStatus: WebhookProcessingStatus;
  errorMessage?: string;
  receivedAt: Date;
  processedAt?: Date;
}

const webhookEventSchema = new Schema<IWebhookEvent>(
  {
    provider: {
      type: String,
      enum: ['razorpay'],
      required: true,
      default: 'razorpay',
    },
    providerEventId: {
      type: String,
      required: true,
      trim: true,
    },
    eventType: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    processingStatus: {
      type: String,
      enum: ['received', 'processed', 'failed', 'ignored'],
      required: true,
      default: 'received',
      index: true,
    },
    errorMessage: {
      type: String,
    },
    receivedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    processedAt: {
      type: Date,
    },
  },
  {
    timestamps: false,
    collection: 'webhook_events',
  }
);

// Enforce strict idempotency per provider event ID
webhookEventSchema.index({ provider: 1, providerEventId: 1 }, { unique: true });

export const WebhookEvent = mongoose.model<IWebhookEvent>('WebhookEvent', webhookEventSchema);

