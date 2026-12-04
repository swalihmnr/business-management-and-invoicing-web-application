import axios from 'axios';

export function extractExactApiError(err: unknown, fallbackMessage: string): string {
  if (axios.isAxiosError(err)) {
    const data = err.response?.data as
      | {
          message?: string;
          errors?: Array<{ field?: string; message?: string }> | Record<string, string[] | string>;
        }
      | undefined;

    if (data) {
      const detailParts: string[] = [];
      if (Array.isArray(data.errors)) {
        for (const item of data.errors) {
          if (item?.message) {
            detailParts.push(item.field ? `${item.field}: ${item.message}` : item.message);
          }
        }
      } else if (data.errors && typeof data.errors === 'object') {
        for (const [field, val] of Object.entries(data.errors)) {
          const text = Array.isArray(val) ? val.join(', ') : String(val);
          if (text) detailParts.push(`${field}: ${text}`);
        }
      }

      if (data.message && detailParts.length > 0) {
        return `${data.message} (${detailParts.join('; ')})`;
      }
      if (detailParts.length > 0) {
        return detailParts.join('; ');
      }
      if (data.message) {
        return data.message;
      }
    }

    if (!err.response) {
      return 'Unable to reach the local backend service. Please make sure the database and backend service are running.';
    }

    return err.message || fallbackMessage;
  }

  if (err instanceof Error && err.message) {
    return err.message;
  }

  return fallbackMessage;
}

