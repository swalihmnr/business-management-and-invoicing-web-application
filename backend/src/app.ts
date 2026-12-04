import express, { Request, Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { env } from './config/env';
import { errorHandler } from './middleware/error.middleware';
import { ApiError } from './utils/ApiError';
import { ApiResponse } from './utils/ApiResponse';
import authRouter from './modules/auth/auth.routes';
import customersRouter from './modules/customers/customers.routes';
import categoriesRouter from './modules/categories/categories.routes';
import productsRouter from './modules/products/products.routes';
import invoicesRouter from './modules/invoices/invoices.routes';
import businessRouter from './modules/business/business.routes';
import inventoryRouter from './modules/inventory/inventory.routes';
import adminRouter from './modules/admin/admin.routes';
import reportsRouter from './modules/reports/reports.routes';
import dataTransferRouter from './modules/data-transfer/data-transfer.routes';

export const app = express();

// Security HTTP headers
app.use(helmet());

// Cross-Origin Resource Sharing
app.use(
  cors({
    origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
    credentials: true,
    exposedHeaders: ['Content-Disposition', 'X-Export-Filename', 'X-Export-Count'],
  })
);

// Body parser
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ extended: true }));

// Request logging in dev
if (env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// Health Check API
app.get('/api/v1/health', (_req: Request, res: Response) => {
  res.json(
    ApiResponse.success('System is healthy and operational', {
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
      version: '1.0.0',
    })
  );
});

// Core API Modules
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/customers', customersRouter);
app.use('/api/v1/categories', categoriesRouter);
app.use('/api/v1/products', productsRouter);
app.use('/api/v1/invoices', invoicesRouter);
app.use('/api/v1/business', businessRouter);
app.use('/api/v1/inventory', inventoryRouter);
app.use('/api/v1/admin', adminRouter);
app.use('/api/v1/reports', reportsRouter);
app.use('/api/v1/data-transfer', dataTransferRouter);

// Handle 404 for unknown endpoints
app.use((req: Request, _res: Response, next) => {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl}`));
});

// Centralized error handling
app.use(errorHandler);

export default app;
