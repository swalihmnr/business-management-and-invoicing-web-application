// Must be imported first before src/config/environment evaluates process.env
process.env['NODE_ENV'] = 'test';
process.env['MONGODB_URI'] = 'mongodb://127.0.0.1:27017/bizinvoice_licensing_test';
process.env['JWT_ACCESS_SECRET'] = 'test_access_secret_at_least_32_characters_long_001';
process.env['JWT_REFRESH_SECRET'] = 'test_refresh_secret_at_least_32_characters_long_002';

