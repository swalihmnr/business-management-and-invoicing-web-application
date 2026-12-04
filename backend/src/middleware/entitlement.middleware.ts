import type { Request, Response, NextFunction } from 'express';
import { ApiError } from '../utils/ApiError';
import {
  BackendLicenseFeatures,
  evaluateLocalLicenseEntitlement,
} from '../services/entitlement.service';

export function requireEntitlementFeature(
  feature: keyof Pick<
    BackendLicenseFeatures,
    'advancedReports' | 'customTemplates' | 'multipleUsers'
  >
) {
  return (_req: Request, _res: Response, next: NextFunction): void => {
    const ent = evaluateLocalLicenseEntitlement();
    if (!ent.enforced) {
      next();
      return;
    }

    if (!ent.valid) {
      next(
        ApiError.forbidden(
          ent.reason || 'An active license is required to access this feature.'
        )
      );
      return;
    }

    if (!ent.features[feature]) {
      next(
        ApiError.forbidden(
          `Your current plan (${ent.planCode || 'basic'}) does not include "${feature}". Please upgrade your subscription.`
        )
      );
      return;
    }

    next();
  };
}

